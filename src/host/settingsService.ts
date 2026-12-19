// 宿主设置服务（#33）：设置定义注册表 + 持久化 + 变更通知的唯一宿主侧入口。
//
// 存储决策（工单 #33 + AGENTS.md「插件设置入口」约定）：context.globalState
// （按用户 profile 持久、跨窗口一致、重启保留，无同步语义）+ 纯代码 schema
// ——不用 workspace.getConfiguration、不声明 contributes.configuration，设置
// 与 VSCode 统一设置中心完全解耦。存储形如 overlay：只记用户显式设置过的
// 键值，默认值永远来自定义表（定义演进时不固化旧默认）。
//
// 本模块不依赖 vscode（SettingsStorage 抽象），可在单测注入假持久层；
// 纯校验逻辑在 shared/settings（单一事实源）。#95 i18n：注册拒绝原因经
// t() 取词（shared/i18n 不引字典，宿主装配后即就绪；未装配回退键名）。
import {
  applySettingsPatch,
  isSettingDefinition,
  sanitizeStoredSettings,
  type SettingDefinition,
  type SettingsPayload,
} from '../shared/settings'
import { t } from '../shared/i18n'

/** 持久层抽象：vscode 层以 context.globalState 实现（Memento 子集） */
export interface SettingsStorage {
  get<T>(key: string): T | undefined
  update(key: string, value: unknown): Thenable<void>
}

/** 设置 overlay 的 globalState 存储键（服务私有层消费） */
export const SETTINGS_STORAGE_KEY = 'vsidian.settings'

/** 变更监听者：保存成功后以新快照调用 */
export type SettingsListener = (values: SettingsPayload, source?: object) => void

/** 保存结果：ok 时 values 为保存后的完整快照 */
export type SettingsApplyResult =
  | { ok: true; values: SettingsPayload }
  | { ok: false; rejected: string[]; reason: 'invalid' | 'storage' }

/** 运行时定义注册结果 */
export interface AddDefinitionsResult {
  ok: boolean
  error?: string
}

export class SettingsService {
  private readonly defs = new Map<string, SettingDefinition>()
  private readonly listeners = new Set<SettingsListener>()
  /**
   * overlay 读-改-写段的进程内串行链：apply 的读-合并-写段在此链上
   * 串行执行，并发保存各自基于旧读全量写会互相覆盖（丢失更新，原
   * PR #581 三审 P2-A 的互斥语义收敛为 apply 单消费方）。链式互斥：
   * 每段等待前一段落定后再进入；只覆盖「读-合并-写」段，通知
   * （listeners）留在链外。
   */
  private overlayWriteChain: Promise<unknown> = Promise.resolve()
  // 连续保存之间可能回放缺少上一笔新增键的旧整表。只保留上一笔已确认补丁，
  // 不缓存完整快照；其他窗口显式写入的值（包括默认值）始终优先。
  private lastConfirmedPatch: SettingsPayload = {}

  constructor(
    private readonly storage: SettingsStorage,
    defs: readonly SettingDefinition[] = [],
    private readonly storageKey: string = SETTINGS_STORAGE_KEY,
  ) {
    // 构造期定义直接信任（编译期类型 + 单一调用点）；运行时注册走
    // addDefinitions 的完整校验
    for (const def of defs) {
      this.defs.set(def.key, def)
    }
  }

  /**
   * 运行时注册定义（#33 集成测试钩子的 fixture 定义经此并入；后续工单
   * 也可用于懒注册场景）。原子：任一定义非法或键已存在则整批拒绝。
   */
  addDefinitions(defs: readonly unknown[]): AddDefinitionsResult {
    for (const candidate of defs) {
      if (!isSettingDefinition(candidate)) {
        return { ok: false, error: t('host.invalidSettingDefinition', { definition: JSON.stringify(candidate) }) }
      }
      if (this.defs.has(candidate.key)) {
        return { ok: false, error: t('host.duplicateSettingKey', { key: candidate.key }) }
      }
    }
    for (const def of defs as readonly SettingDefinition[]) {
      this.defs.set(def.key, def)
    }
    return { ok: true }
  }

  /** 当前定义表（设置页渲染依据） */
  getDefinitions(): readonly SettingDefinition[] {
    return [...this.defs.values()]
  }

  /** 当前生效快照：默认值 + 存量 overlay 清洗（无效恢复默认、未知忽略） */
  getSnapshot(): SettingsPayload {
    return sanitizeStoredSettings(
      this.getDefinitions(),
      this.storage.get<Record<string, unknown>>(this.storageKey),
    )
  }

  /**
   * 保存补丁（设置页 settings.set / 测试钩子入口）：
   * 1. 纯函数整批校验（未知键、类型不符拒绝——半批落地会让「无效值恢复
   *    默认」漂移为部分生效）
   * 2. overlay 合并后持久化；写失败返回 storage 失败且不通知
   * 3. 成功后以新快照通知全部监听者（宿主层在此接广播到编辑器面板）
   *
   * 同一 overlay 的读改写由本服务串行化；跨键的整表广播竞争由激活入口
   * 注入的 globalState 队列处理。
   */
  async apply(patch: unknown, source?: object): Promise<SettingsApplyResult> {
    const current = this.getSnapshot()
    const result = applySettingsPatch(this.getDefinitions(), current, patch)
    if (!result.ok) {
      return { ok: false, rejected: result.rejected, reason: 'invalid' }
    }
    // 只持久化本次已验证的键，使用定义表归一后的值，不把其余默认值固化进 overlay。
    const normalizedPatch = Object.fromEntries(
      Object.keys(patch as Record<string, unknown>).map((key) => [key, result.merged[key]]),
    )
    let values: SettingsPayload | undefined
    try {
      // 读-合并-写经串行链执行：并发保存都在最新 overlay 上合并，
      // 不各自基于旧读全量写互相覆盖
      values = await this.enqueueOverlayWrite(async () => {
        const read = () => this.storage.get<Record<string, unknown>>(this.storageKey) ?? {}
        const keys = Object.keys(normalizedPatch)
        const previousKeys = Object.keys(this.lastConfirmedPatch)
        const matches = (saved: Record<string, unknown>) => keys.every(key => saved[key] === normalizedPatch[key]) &&
          previousKeys.every(key => Object.hasOwn(saved, key))
        const before = { ...this.lastConfirmedPatch, ...read() }
        await this.storage.update(this.storageKey, { ...before, ...normalizedPatch })
        let saved = read()
        // VS Code 1.82.3 的旧整表广播可能让 update 成功后仍读到写前值。
        // 仅此时按最新 overlay 补写一次，不覆盖其他窗口对同一键的新选择。
        if (!matches(saved)) {
          // 写前已补全的键也可能在旧整表里缺失。只有明确存在的第三值才是冲突。
          if (keys.some(key => Object.hasOwn(saved, key) && saved[key] !== before[key] && saved[key] !== normalizedPatch[key])) return
          const carry = Object.fromEntries(previousKeys.map(key => [key, before[key]]))
          await this.storage.update(this.storageKey, { ...carry, ...saved, ...normalizedPatch })
          saved = read()
          if (!matches(saved)) return
        }
        this.lastConfirmedPatch = normalizedPatch
        return sanitizeStoredSettings(this.getDefinitions(), saved)
      })
    } catch {
      return { ok: false, rejected: [], reason: 'storage' }
    }
    if (!values) return { ok: false, rejected: [], reason: 'storage' }
    for (const listener of this.listeners) {
      listener(values, source)
    }
    return { ok: true, values }
  }

  /** 把「读-合并-写」段排入串行链（P2-A）：后进者等待先进者落定 */
  private enqueueOverlayWrite<T>(step: () => Promise<T>): Promise<T> {
    const next = this.overlayWriteChain.then(step, step)
    this.overlayWriteChain = next.catch(() => undefined)
    return next
  }

  /** 等待已接受的保存（含回读和补写）；失败由各自的 apply 回传。 */
  async drainWrites(): Promise<void> {
    await this.overlayWriteChain
  }

  /** 订阅变更；返回取消函数 */
  onChange(listener: SettingsListener): () => void {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }
}
