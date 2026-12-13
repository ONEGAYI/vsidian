// T06（#355）附加组件历史协调器（宿主侧，per 目标文档）。
//
// 职责（T03 留下的本体工作 + V01 放行边界 F1–F6 的生产形态）：
// - **条目流重建**：以版本对位模型（expectedNextVersion 单调链）观察目标
//   文档的全部变更回流——前向写入按归属（DocumentSession.editOriginAtVersion
//   对位，外来写入无归属）记 addon/foreign 条目；不依赖文本全等（V01 探针
//   语义由来源元数据管线替代）。
// - **非原子归属判定（HistoryBoundaryUnavailable）**：joinPrevious 提交的
//   业务闸门——已应用栈顶是附加组件条目（组顶未被外来写入打断）才接受；
//   空日志 / 仅外来写入 / 组顶被打断 / 映射失配四种形态都拒绝。
// - **外部回流补完（F3 前置检查 + F4 版本吸收）**：原生入口（webview
//   Ctrl+Z / 宿主单步）撤销/重做落在修饰组中部时，协调器自动补完剩余
//   组步骤（经 DocumentSession.enqueueHistory 串行执行）；自驱步骤的
//   回流按预期版本与实际方向吸收，不当作外部对账。
// - **撤回单位**：同组条目（组首 atomic 提交 + 其后 joinPrevious 各自成条
//   或合并笔）连续撤回/重做。Live 连续键入以独立段号成组，其他外来条目单步。
// - **持久化快照**：条目边界文本指纹（FNV-1a 64）+ 应用指针；重启恢复
//   以当前权威文本指纹对账——恰为某条目边界即归位继续，否则保守 lost
//   （V01 矩阵 12 语义：拒绝分组协调 ≠ 历史为空，宿主原生单步仍可用）。
//
// 事实源：docs/specs/vsidian-addons-tickets/t03.md「实施落档」（留 T06
// 清单）、docs/research/vsidian-addons-v01-history-probe.md（F1–F6 与放行
// 协议七条）、docs/design/vsidian-addon-api.md §6、ADR-0012 Q29。
//
// 纯逻辑（无 vscode/DOM 依赖）：回流/归属查询/组执行/持久化经端口注入。
import type { EditOriginMeta } from '../shared/editOrigin'
import type { HostHistoryGroupResult } from './documentSession'

/** 归属查询结果（外来写入返回 undefined；joined 为合并笔并入来源） */
export type CoordinatorOriginLookup = (version: number) =>
  { origin: EditOriginMeta; joined?: EditOriginMeta[] } | undefined

export interface AddonHistoryCoordinatorPorts {
  /** 占到文档队列位置后才做补完计划；run 在该位置直接执行，不能再次入队。 */
  enqueueHistory(
    op: 'undo' | 'redo', task: (run: (steps: number) => Promise<HostHistoryGroupResult>) => Promise<void>,
  ): Promise<void>
  /** 版本 → 来源归属查询（DocumentSession.editOriginAtVersion + joined） */
  originAt: CoordinatorOriginLookup
  /** 持久化快照保存（provider 注入 workspaceState；缺省不存） */
  save?(snapshot: AddonHistorySnapshotData): void
  /** 诊断日志（provider 注入；缺省静默） */
  log?(stage: string, detail: string): void
}

/** 一条宿主历史条目的协调器记录（版本对位；无文本） */
interface CoordinatorEntry {
  /** 落定版本（归属对位锚 = 该笔 edit.ack(ok) 同源 version） */
  version: number
  owner: 'addon' | 'foreign'
  /** 组件组首的 opId。用户键入对组件仍是 foreign，不可作为 joinPrevious 目标。 */
  groupId?: string
  /** 连续键入只占一个条目；记录实际 WorkspaceEdit 步数，不保留逐字副本。 */
  typingSteps?: number
  /** 本条目是否组首（atomic 建组） */
  atomic?: boolean
  /** 并入本条目的 joinPrevious opId 列表（合并笔：逐次来源保留） */
  joinedOpIds?: string[]
}

/** 一段键入以条目本身为组，组件组则可跨多条目。 */
type HistoryGroup = CoordinatorEntry | string
function groupOf(entry: CoordinatorEntry | undefined): HistoryGroup | undefined {
  return entry?.typingSteps ? entry : entry?.groupId
}

/** 持久化快照（workspaceState 载荷形态）：entries + 应用指针 + 保存时刻
 *  的权威文本指纹（恢复对账锚——当前文本与保存态一致才采信指针） */
export interface AddonHistorySnapshotData {
  entries: CoordinatorEntry[]
  applied: number
  /** 已完整应用的条目之后，下一键入段已应用的原生步数。 */
  partial?: number
  /** 指针已越过已知区底部时，记录仍需原生单步重做的旧历史。 */
  oldRegionDepth?: number
  lost: boolean
  /** 快照保存时刻的权威版本（恢复后仅作观测） */
  version: number
  /** 保存时刻权威全文指纹（恢复对账：当前文本一致 = 指针仍有效） */
  textHash?: string
}

/** 拒绝原因（与 V01 探针语义对齐：empty ≠ mapping-lost） */
export type CoordinatorReject = 'empty' | 'mapping-lost' | 'boundary-unavailable'

/** 文本指纹（FNV-1a 64 位十六进制；碰撞概率对恢复对账足够） */
export function textFingerprint(text: string): string {
  let hash = 0xcbf29ce484222325n
  for (let i = 0; i < text.length; i++) {
    hash ^= BigInt(text.charCodeAt(i))
    hash = (hash * 0x100000001b3n) & 0xffffffffffffffffn
  }
  return hash.toString(16)
}

const ENTRY_LIMIT = 512

/**
 * 单目标文档的历史协调器。线程模型：回流观察与补完发起由 provider 在
 * onDidChangeTextDocument 同步链调用（VSCode 事件循环内串行）；补完执行
 * 异步挂 session 队列，其回流经自驱吸收分支处理。
 */
export class AddonHistoryCoordinator {
  private entries: CoordinatorEntry[] = []
  private applied = 0
  private partial = 0
  /** 快照失配时不导入旧条目、继续拒绝组件归组；本次会话仍能从空表
   *  记录新键入。运行中版本链断裂（lostFlag）则停止一切分组。 */
  private readonly staleSnapshot: boolean = false
  private lostFlag = false
  /** 版本对位链：下一条预期回流的版本号（缺口/超前即失配） */
  private expectedNextVersion: number
  private lastTypingKey?: string
  /** 协调器创建前旧历史区的已撤深度（外部 undo 越过条目区底部时累计，
   *  redo 先消费旧区再回条目区——宿主栈序的精确镜像，防止指针错位） */
  private oldRegionDepth = 0
  /** 尚在队列中等待的原生补完，仅同组同向的后续单步可沿用。 */
  private queuedCompletion?: { op: 'undo' | 'redo'; group: HistoryGroup }
  /** 在途自驱组执行；只接受连续版本的同向回流。 */
  private selfDriven: { op: 'undo' | 'redo'; steps: number; absorbed: number } | null = null

  constructor(
    private readonly ports: AddonHistoryCoordinatorPorts,
    initial: { version: number; restore?: AddonHistorySnapshotData; initialText?: string },
  ) {
    this.expectedNextVersion = initial.version + 1
    if (initial.restore && !initial.restore.lost && initial.initialText !== undefined) {
      // 持久化恢复：当前权威文本与保存态一致（指纹对账）→ 采信应用指针
      // 继续；不一致 → 保守 lost（不猜测、不重建——V01 restore 语义：
      // 拒绝分组协调 ≠ 历史为空，宿主原生单步仍可用）
      const snap = initial.restore
      if (snap.textHash !== undefined && snap.textHash === textFingerprint(initial.initialText)) {
        this.entries = snap.entries.map((e) => ({ ...e }))
        this.applied = Math.min(snap.applied, this.entries.length)
        this.partial = snap.partial ?? 0
        this.oldRegionDepth = snap.oldRegionDepth ?? 0
        this.expectedNextVersion = initial.version + 1
        this.ports.log?.('addon-history-restored', `entries=${this.entries.length} applied=${this.applied}`)
      } else {
        this.staleSnapshot = true
        this.ports.log?.('addon-history-restore-lost', 'current text differs from persisted state')
      }
    }
  }

  get lost(): boolean {
    return this.staleSnapshot || this.lostFlag
  }

  get appliedCount(): number {
    let count = this.partial
    for (let i = 0; i < this.applied; i++) count += this.entries[i]!.typingSteps ?? 1
    return count
  }

  /** 观测快照（测试钩子与诊断） */
  observe(): { entries: readonly CoordinatorEntry[]; applied: number; lost: boolean; expectedNextVersion: number } {
    return { entries: this.entries, applied: this.applied, lost: this.lost, expectedNextVersion: this.expectedNextVersion }
  }

  /**
   * 业务闸门（joinPrevious 归属判定——DocumentSession.onOriginGate 的后端）：
   * 已应用栈顶是附加组件条目才可归属（V01 保守口径：组顶被外来写入打断
   * 即无可确认前项）；atomic 恒放行（自建新组与协调无关——文本管线照常）。
   * lost 状态下 joinPrevious 同样拒绝（映射不可验证 ≠ 有可确认前项）。
   */
  gateSubmit(origin: EditOriginMeta): boolean {
    if (origin.undo !== 'joinPrevious') {
      return true
    }
    if (this.lost || this.partial) {
      return false
    }
    const top = this.entries[this.applied - 1]
    return top !== undefined && top.owner === 'addon' && top.groupId !== undefined
  }

  /**
   * 变更回流观察（provider 在 session.handleDocChanged 之后同步喂入；
   * contentChanges 为空的事件不喂）。返回是否保持健康（lost 后仍可喂，
   * 幂等拒绝）。
   */
  observeChange(change: { version: number; reason?: 'undo' | 'redo'; typingKey?: string; historySpan?: number }): void {
    if (this.lostFlag) {
      return
    }
    if (change.version !== this.expectedNextVersion) {
      // 版本链缺口/超前（协调器未见的变更或重启重排）：映射不可验证
      this.markLost(`版本链失配：期望 ${this.expectedNextVersion} 实到 ${change.version}`)
      return
    }
    this.expectedNextVersion = change.version + 1
    // 反向回流可能已经回到原端点，此时根本不会再触发补完。须在移动指针前
    // 作废旧意图，不能只等下一次入队替换；新写入也会截断旧历史分支。
    if (this.queuedCompletion?.op !== change.reason) this.queuedCompletion = undefined
    const driven = this.selfDriven && this.selfDriven.absorbed < this.selfDriven.steps ? this.selfDriven : null
    if (driven && change.reason !== driven.op) {
      this.markLost('unexpected document change during history group execution')
      return
    }
    if (change.reason === undefined) {
      this.noteForward(change.version, change.typingKey)
      return
    }
    this.lastTypingKey = undefined
    const span = change.historySpan ?? 1
    if (span !== 1 && (driven || !this.collapseNativeSpan(change.reason, span))) {
      this.markLost('native history delta did not match the tracked entries')
      return
    }
    // 自驱和外部单步只推进一次同一指针；自驱不再递归发起补完。
    if (driven) driven.absorbed++
    this.noteHistoryBackflow(change.reason, !driven)
  }

  /** 归属登记（onEditAttributed 观测面——前向条目的归属对位补充；正常
   *  顺序下 observeChange 已按查询面对位，本方法兜底迟到的兜底确认归属） */
  noteAttribution(version: number, origin: EditOriginMeta, joined?: EditOriginMeta[]): void {
    if (this.lost) {
      return
    }
    const entry = this.entries.find((e) => e.version === version)
    if (!entry || entry.owner !== 'foreign' || entry.typingSteps !== undefined) {
      return // addon 条目已在 noteForward 对位（或版本未知——版本链已守）
    }
    const classified = this.classifyAddonEntry(origin, joined)
    if (classified) {
      Object.assign(entry, classified)
    }
  }

  /** 诊断、快捷键和外部补完共用同一计划。旧区重做先原生单步推进，
   *  旧快照失效时只有当前会话已确认的键入段可信。 */
  private planGroup(op: 'undo' | 'redo') {
    if (this.lostFlag) return { reject: 'mapping-lost' } as const
    if (op === 'redo' && this.oldRegionDepth > 0) return { steps: 0 } as const
    const head = this.entries[op === 'undo' && !this.partial ? this.applied - 1 : this.applied]
    if (this.staleSnapshot && !head?.typingSteps) return { reject: 'mapping-lost' } as const
    if (!head) return { reject: 'empty' } as const
    if (head.typingSteps) {
      const steps = op === 'undo' ? this.partial || head.typingSteps : head.typingSteps - this.partial
      return { group: head, steps }
    }
    const group = head.groupId
    return { group, steps: group === undefined ? 0 : this.contiguousGroupCount(op, group) }
  }

  planCompletion(op: 'undo' | 'redo'): { steps: number } | { reject: CoordinatorReject } {
    const plan = this.planGroup(op)
    return plan.reject ? { reject: plan.reject } : { steps: plan.steps }
  }

  /** 已在文档队列内的快捷键请求必须就地执行整段。若先单步再把余步
   *  排到队尾，连按两次时第二次会先消费第一段的一步。 */
  runTypingHistory(
    op: 'undo' | 'redo', run: (steps: number) => Promise<HostHistoryGroupResult>,
  ): Promise<boolean> | undefined {
    if (this.selfDriven) return
    const plan = this.planGroup(op)
    if (typeof plan.group === 'object' && plan.steps > 1) return this.runGroup(op, plan.steps, run)
  }

  /** 版本推进不等于完成预期的撤销。每次再发原生命令前核对上一笔实际
   *  回流；未经过协调器的原生探针仍由端口自行核对路由和版本。 */
  canExecuteHistoryStep(op: 'undo' | 'redo', remaining: number, version: number): boolean {
    const group = this.selfDriven
    return !group || (!this.lostFlag && group.op === op && group.steps - group.absorbed === remaining &&
      version + 1 === this.expectedNextVersion)
  }

  /** 持久化快照：以当前权威全文指纹为对账锚（保存态 = 指针态——恢复
   *  时文本一致才采信指针；条目本身不持文本，纯版本模型不变） */
  serialize(version: number, text: string): AddonHistorySnapshotData {
    return {
      entries: this.entries.map((e) => ({ ...e })),
      applied: this.applied,
      partial: this.partial,
      oldRegionDepth: this.oldRegionDepth,
      lost: this.lost,
      version,
      textHash: textFingerprint(text),
    }
  }

  /** 显式标失（外部失配信号） */
  markLost(reason: string): void {
    if (this.lostFlag) {
      return
    }
    this.lostFlag = true
    this.ports.log?.('addon-history-lost', reason)
  }

  // ---- 内部 ----

  /** 只有文档版本连续、同页同段的键入可以相接。撤销后另起分支，即使
   *  页面尚未收到回流、仍带上一段号，也不接到旧分支。 */
  private noteForward(version: number, typingKey?: string): void {
    // 新写入截断可重做尾部（Undo 后新写的宿主语义——V01 场景 6）：协调器
    // 条目的 redo 区与旧区已撤条目（oldRegionDepth）一并作废
    if (this.partial) {
      this.entries[this.applied++]!.typingSteps = this.partial
      this.partial = 0
    }
    if (this.applied < this.entries.length) {
      this.entries.length = this.applied
    }
    this.oldRegionDepth = 0
    const attribution = this.staleSnapshot ? undefined : this.ports.originAt(version)
    let entry: CoordinatorEntry
    if (attribution) {
      const classified = this.classifyAddonEntry(attribution.origin, attribution.joined)
      entry = classified === null
        // 理论不可达（joinPrevious 无前项已被 gate 拒绝）；防御退 foreign，
        // 迟到归属兜底（noteAttribution）可矫正
        ? { version, owner: 'foreign' }
        : { version, owner: 'addon', ...classified }
    } else if (typingKey !== undefined) {
      const top = this.entries[this.applied - 1]
      if (this.lastTypingKey === typingKey && top?.typingSteps) {
        top.typingSteps++
        return
      }
      entry = { version, owner: 'foreign', typingSteps: 1 }
    } else {
      entry = { version, owner: 'foreign' }
    }
    this.lastTypingKey = typingKey
    this.entries.push(entry)
    this.applied = this.entries.length
    while (this.entries.length > ENTRY_LIMIT) {
      this.entries.shift()
      this.applied -= 1
    }
  }

  /** addon 条目的组归类：atomic 开新组（组 ID = opId）；joinPrevious 并入
   *  当前已应用栈顶的组（gate 已保证栈顶为 addon 条目——防御失配时退
   *  foreign，由 noteAttribution 兜底矫正） */
  private classifyAddonEntry(
    origin: EditOriginMeta,
    joined?: EditOriginMeta[],
  ): Partial<CoordinatorEntry> | null {
    if (origin.undo === 'atomic') {
      return {
        owner: 'addon',
        groupId: origin.opId,
        atomic: true,
        ...(joined && joined.length > 0 ? { joinedOpIds: joined.map((j) => j.opId) } : {}),
      }
    }
    const top = this.entries[this.applied - 1]
    if (top !== undefined && top.owner === 'addon' && top.groupId !== undefined) {
      return {
        owner: 'addon',
        groupId: top.groupId,
        ...(joined && joined.length > 0 ? { joinedOpIds: joined.map((j) => j.opId) } : {}),
      }
    }
    return null
  }

  /** 源码编辑器可把多次变更合为一个原生历史项。只有实际增量精确匹配、
   *  整段均为无组外来写入时才合并，重做也只占一步。 */
  private collapseNativeSpan(op: 'undo' | 'redo', span: number): boolean {
    if (span < 2 || this.partial || this.oldRegionDepth) return false
    const start = op === 'undo' ? this.applied - span : this.applied
    if (start < 0 || start + span > this.entries.length) return false
    for (let i = start; i < start + span; i++) {
      if (groupOf(this.entries[i]) !== undefined) return false
    }
    this.entries.splice(start, span - 1)
    if (op === 'undo') this.applied -= span - 1
    return true
  }

  /** 指针只跨过完整条目；组内中断时 partial 精确保留键入段内的位置。 */
  private noteHistoryBackflow(reason: 'undo' | 'redo', complete: boolean): void {
    if (reason === 'undo') {
      if (!this.partial && this.applied === 0) {
        // 条目区已撤空：外部 undo 作用于协调器创建前的旧历史区——累计
        // 深度（redo 先回旧区再回条目区；宿主栈序镜像），不 lost
        this.oldRegionDepth += 1
        return
      }
      if (!this.partial) {
        this.applied--
        this.partial = this.entries[this.applied]!.typingSteps ?? 1
      }
      this.partial--
      if (complete) this.considerCompletion('undo', groupOf(this.entries[this.applied]))
      return
    }
    // redo：先消费旧区已撤条目（宿主栈序），再进条目区
    if (this.oldRegionDepth > 0) {
      this.oldRegionDepth -= 1
      return
    }
    if (this.applied >= this.entries.length) {
      this.markLost('external redo hit entry invisible to coordinator (pointer at top, no old-region depth)')
      return
    }
    const redone = this.entries[this.applied]!
    if (++this.partial === (redone.typingSteps ?? 1)) {
      this.applied++
      this.partial = 0
    }
    if (complete) this.considerCompletion('redo', groupOf(redone))
  }

  /** 只补已被撤销/重做的组，不能从移动后的指针重新选择相邻组。 */
  private considerCompletion(op: 'undo' | 'redo', groupId: HistoryGroup | undefined): void {
    if (groupId === undefined || this.planGroup(op).group !== groupId) {
      return
    }
    if (this.queuedCompletion?.op === op && this.queuedCompletion.group === groupId) return
    const intent = { op, group: groupId }
    this.queuedCompletion = intent
    // 已排队的 Live 请求优先消费同段剩余步数。轮到原生补完时若已跨段，
    // 直接退出，既不占用前一请求的回流，也不多撤下一段。
    void this.ports.enqueueHistory(op, async run => {
      if (this.queuedCompletion !== intent) return
      this.queuedCompletion = undefined
      const plan = this.planGroup(op)
      if (plan.group === groupId) await this.runGroup(op, plan.steps, run)
    }).catch(err => this.markLost(`history queue failed: ${String(err)}`))
  }

  private async runGroup(
    op: 'undo' | 'redo', steps: number, run: (steps: number) => Promise<HostHistoryGroupResult>,
  ): Promise<boolean> {
    this.selfDriven = { op, steps, absorbed: 0 }
    let result: HostHistoryGroupResult
    try {
      result = await run(steps)
    } catch (err) {
      this.selfDriven = null
      this.markLost(`补完执行异常：${String(err)}`)
      return false
    }
    const absorbed = this.selfDriven.absorbed
    this.selfDriven = null
    if (result.aborted !== undefined) {
      this.ports.log?.('addon-history-aborted', `${op} steps=${steps} executed=${result.executedSteps} reason=${result.aborted}`)
    }
    if (absorbed !== result.executedSteps || (!result.aborted && result.executedSteps !== steps)) {
      this.markLost(`补完核对失配：absorbed=${absorbed} executed=${result.executedSteps} planned=${steps}`)
    }
    return result.executedSteps > 0
  }

  /** 指针起属于指定组的连续条目数。指针落在别组或空栈时为零。 */
  private contiguousGroupCount(op: 'undo' | 'redo', groupId: string): number {
    let count = 0
    if (op === 'undo') {
      for (let i = this.applied - 1; groupOf(this.entries[i]) === groupId; i--) count++
    } else {
      for (let i = this.applied; groupOf(this.entries[i]) === groupId; i++) count++
    }
    return count
  }
}
