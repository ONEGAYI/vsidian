// P2-04（#281）目标编辑端口绑定表（宿主纯逻辑）：嵌入内部 Live 与宿主 B
// 会话之间的虚拟面板登记簿。provider 负责校验来源（会话 + hoverSourcePin）
// 与 B 会话接入；本模块只管端口簿记——portId 分配、按面板/端口索引、
// 出站推送白名单信封（B 会话的编辑通道事件 → refEdit.push）、释放后迟到
// 消息的拒收判定。纯逻辑可单测；vscode API 依赖留 provider。
import type { HostToWebview, RefEditHostEvent, WebviewToHost } from '../shared/protocol'
import { isHostToWebview } from '../shared/protocol'

/** 一条目标编辑端口绑定：B 会话上的一个虚拟面板 */
export interface RefEditBinding {
  /** B 会话（DocumentSession）上的虚拟面板 id（= webview 侧 portId） */
  portId: string
  /** B 的规范 file URI 串（B 会话注册键） */
  targetUri: string
  /** B 的平台分隔符 fsPath（dirty 推送与 webview 侧目标身份） */
  fsPath: string
  /** B 会话内的虚拟面板 sessionId（attachPanel 分配——会话消息路由用；
   *  与 portId（webview 侧端口身份）分开建模） */
  virtualSessionId: string
  /** 来源面板：A 的会话 id 与文档 URI（认证与回包路由） */
  panelSessionId: string
  panelDocUri: string
  /** occurrence 标识（嵌入实例键；bind 校验用） */
  occurrence: string
  /** 最近推送的 dirty 值（去重：dirty 推送只在变化时发） */
  lastDirty: boolean | undefined
}

/** 出站推送白名单：B 会话对虚拟面板 send 的消息中，编辑通道事件与资源
 *  回包（P2-11）进入 refEdit.push 信封；其余（locale.changed /
 *  settings.snapshot / view.state.request 等面板级消息）不进目标端口通道
 *  ——它们经 ready 注入的 init 之后的补发只对根面板有意义。
 *  资源回包经信封按 portId 定向回推（不广播根面板——实例管理器的 reqId
 *  空间与 A 面板独立，广播投递会在撞号时错插错图）。#381 T06 起双链联想
 *  回包与失效信号同信封（B 内候选的迟到守卫在 webview 实例侧——reqId/
 *  generation/会话三重，信封只负责定向回推）。返回 null = 不推送。 */
export function wrapRefEditPush(
  binding: RefEditBinding,
  message: HostToWebview,
): HostToWebview | null {
  switch (message.kind) {
    case 'init':
    case 'edit.ack':
    case 'doc.changed':
    case 'doc.resync':
    case 'session.suspended':
    case 'image.result':
    case 'image.invalidate':
    case 'image.paste.result':
    case 'refresh.invalidated':
    case 'linkIcon.web.result':
    case 'linkIcon.local.result':
    case 'wikilink.query.result':
    case 'wikilink.heading.query.result':
    case 'wikilink.block.query.result':
    case 'wikilink.block.accept.result':
    case 'wikilink.invalidate':
      return { kind: 'refEdit.push', portId: binding.portId, fsPath: binding.fsPath, message: message as RefEditHostEvent }
    default:
      return null
  }
}

/**
 * 目标编辑端口绑定表：portId → 绑定；面板（A docUri + sessionId）→ 端口集。
 * 生命周期：bind 登记（同面板同 occurrence 重复 bind 先释放旧端口——幂等
 * 重挂）；unbind / 面板销毁整体释放。释放后 portId 不复用（迟到消息按
 * portId 查不到即拒收，无需代次）。
 */
export class RefEditPortRegistry {
  private readonly byPort = new Map<string, RefEditBinding>()
  private readonly byPanel = new Map<string, Set<string>>()
  /** P2-13（#290）面板级「曾成功写入」记账：panelKey → 该面板端口
   *  edit.ack(ok) 过的目标集合。端口释放（离屏回收 / 切 Reading）不清——
   *  父标签关闭交接的判定集合 = 关闭时活跃端口 ∪ 本记账（ADR-0010
   *  「引用编辑涉及且仍有未保存修改的 B」）。随 releasePanel 整体清账 */
  private readonly editAckByPanel = new Map<string, Set<string>>()
  private nextPortSeq = 1

  /** P2-13（#290）登记一次成功写入（该面板的端口编辑已确认写入目标） */
  noteEditAck(panelSessionId: string, panelDocUri: string, targetUri: string): void {
    const key = `${panelDocUri}\n${panelSessionId}`
    let targets = this.editAckByPanel.get(key)
    if (!targets) {
      targets = new Set()
      this.editAckByPanel.set(key, targets)
    }
    targets.add(targetUri)
  }

  /** P2-13（#290）该面板曾成功写入的目标集合（未登记面板为空数组）。
   *  releasePanel 清账前读取——交接判定的第二来源 */
  panelEditTargets(panelSessionId: string, panelDocUri: string): string[] {
    return [...(this.editAckByPanel.get(`${panelDocUri}\n${panelSessionId}`) ?? [])]
  }

  allocate(): string {
    return `refport-${this.nextPortSeq++}`
  }

  /** 登记绑定（同面板同 occurrence 已有绑定时返回旧 portId 由调用方先释放） */
  register(binding: RefEditBinding): void {
    this.byPort.set(binding.portId, binding)
    const panelKey = this.panelKeyOf(binding)
    let ports = this.byPanel.get(panelKey)
    if (!ports) {
      ports = new Set()
      this.byPanel.set(panelKey, ports)
    }
    ports.add(binding.portId)
  }

  /** 按 portId 查询；面板身份不符（跨面板伪造）返回 null */
  lookup(portId: string, panelSessionId: string, panelDocUri: string): RefEditBinding | null {
    const binding = this.byPort.get(portId)
    if (!binding || binding.panelSessionId !== panelSessionId || binding.panelDocUri !== panelDocUri) {
      return null
    }
    return binding
  }

  /** 同面板同 occurrence 的既有绑定（重复 bind 幂等释放用） */
  findOccurrence(panelSessionId: string, panelDocUri: string, occurrence: string): RefEditBinding | null {
    for (const binding of this.byPort.values()) {
      if (binding.panelSessionId === panelSessionId && binding.panelDocUri === panelDocUri &&
        binding.occurrence === occurrence) {
        return binding
      }
    }
    return null
  }

  /** 某目标 fsPath 的全部活跃绑定（dirty 推送按目标路由到来源面板） */
  byTarget(fsPath: string): RefEditBinding[] {
    return [...this.byPort.values()].filter((b) => b.fsPath === fsPath)
  }

  /** 来源面板的活跃端口；不含已释放端口的编辑记账。 */
  panelBindings(panelSessionId: string, panelDocUri: string): RefEditBinding[] {
    const bindings: RefEditBinding[] = []
    for (const portId of this.byPanel.get(`${panelDocUri}\n${panelSessionId}`) ?? []) {
      const binding = this.byPort.get(portId)
      if (binding) bindings.push(binding)
    }
    return bindings
  }

  panelBindingCount(panelSessionId: string, panelDocUri: string): number {
    return this.byPanel.get(`${panelDocUri}\n${panelSessionId}`)?.size ?? 0
  }

  /** B 会话的虚拟面板写回落定时，反查需复核休眠门禁的来源面板。 */
  findByVirtualSession(targetUri: string, virtualSessionId: string): RefEditBinding | null {
    for (const binding of this.byPort.values()) {
      if (binding.targetUri === targetUri && binding.virtualSessionId === virtualSessionId) return binding
    }
    return null
  }

  /** 释放端口；返回被释放的绑定（调用方据此 detach B 会话面板） */
  release(portId: string): RefEditBinding | undefined {
    const binding = this.byPort.get(portId)
    if (!binding) {
      return undefined
    }
    this.byPort.delete(portId)
    const ports = this.byPanel.get(this.panelKeyOf(binding))
    ports?.delete(portId)
    if (ports?.size === 0) {
      this.byPanel.delete(this.panelKeyOf(binding))
    }
    return binding
  }

  /** 面板（A）销毁时整体释放：返回全部该面板的绑定；P2-13 记账同清 */
  releasePanel(panelSessionId: string, panelDocUri: string): RefEditBinding[] {
    const key = `${panelDocUri}\n${panelSessionId}`
    this.editAckByPanel.delete(key)
    const released: RefEditBinding[] = []
    for (const portId of [...(this.byPanel.get(key) ?? [])]) {
      const binding = this.release(portId)
      if (binding) {
        released.push(binding)
      }
    }
    return released
  }

  /** #316 面板整体释放的保留记账变体（webview 重载/重显收编路径）：端口族
   *  随 webview 重建作废（webview 侧端口状态库随重建丢失，旧 portId 无人再
   *  引用），但「曾成功写入」记账保留到面板真正销毁（releasePanel 清账）
   *  ——重载→关闭链路的 dirty 交接判定（#290）不漏。释放面与 releasePanel
   *  一致（调用方据此逐绑定 detach B 会话虚拟面板） */
  releasePanelKeepAck(panelSessionId: string, panelDocUri: string): RefEditBinding[] {
    const released: RefEditBinding[] = []
    for (const portId of [...(this.byPanel.get(`${panelDocUri}\n${panelSessionId}`) ?? [])]) {
      const binding = this.release(portId)
      if (binding) {
        released.push(binding)
      }
    }
    return released
  }

  /** B 文档会话释放（B 面板全部关闭）时整体释放指向它的端口 */
  releaseTarget(targetUri: string): RefEditBinding[] {
    const released: RefEditBinding[] = []
    for (const [portId, binding] of [...this.byPort]) {
      if (binding.targetUri === targetUri) {
        this.release(portId)
        released.push(binding)
      }
    }
    return released
  }

  size(): number {
    return this.byPort.size
  }

  /** #316 观测面（_test.refPortStats 数据源）：活跃端口数与 portId 清单
   *  ——集成用例断言「面板销毁/重载后旧 portId 消失、孤儿不产生」的证据 */
  stats(): { size: number; portIds: string[] } {
    return { size: this.byPort.size, portIds: [...this.byPort.keys()] }
  }

  private panelKeyOf(binding: RefEditBinding): string {
    return `${binding.panelDocUri}\n${binding.panelSessionId}`
  }
}

/** refEdit.message 的内消息是否属于端口通道（冗余防线：协议校验已白名单，
 *  provider 路由前再判定一次——错误路由直接写 B 的代价高）。P2-11 起资源
 *  消息同通道：B 会话按自身 docUri 守卫并以 B 目录/根边界解析执行；P2-14
 *  起 codeblock.copy 同通道（复制文本经 B 会话 EOL 归一后走宿主剪贴板）。
 *  #381 T06 起双链联想查询族同通道：宿主在 provider 层以 B 为来源文档执行
 *  （不走 B 会话的 handleWebviewMessage——DocumentSession 对该族显式
 *  no-op，执行体与索引服务在 provider 域）。 */
export function isRefEditClientMessage(message: WebviewToHost): boolean {
  switch (message.kind) {
    case 'edit.request':
    case 'conflict.report':
    case 'composition.changed':
    case 'history.request':
    case 'sync.request':
    case 'conflict.action':
    case 'link.activate':
    case 'wikilink.activate':
    case 'image.request':
    case 'image.paste':
    case 'refresh.request':
    case 'codeblock.copy':
    case 'linkIcon.web.resolve':
    case 'linkIcon.local.resolve':
    case 'wikilink.query':
    case 'wikilink.heading.query':
    case 'wikilink.block.query':
    case 'wikilink.block.accept':
    case 'wikilink.block.linked':
    case 'wikilink.block.cancel':
      return true
    default:
      return false
  }
}

/** 出站信封校验（wrapRefEditPush 产物自检；防御性） */
export function isRefEditPushMessage(message: HostToWebview): boolean {
  return message.kind === 'refEdit.push' && isHostToWebview(message)
}
