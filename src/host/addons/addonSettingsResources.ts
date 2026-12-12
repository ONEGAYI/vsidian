import type { AddonResourceState, AddonResourceTask } from '../../shared/addonRuntimeResources'
import type { SettingsResourceCommand, SettingsResourceSnapshot } from '../../shared/addonSettingsResources'
import type { AddonResourceSession } from './addonRuntimeResources'

/** 一页的所有资源行共用同一份复核结果及安装任务。切页先撤下订阅，再中止在途操作。 */
export class SettingsResourcePanel {
  private readonly subscription: { dispose(): void }
  private disposed = false
  private operation?: AbortController
  private snapshot: SettingsResourceSnapshot = {}

  constructor(
    private readonly session: AddonResourceSession,
    private readonly post: (snapshot: SettingsResourceSnapshot) => void,
  ) {
    this.subscription = session.onSettingsChanged(state => {
      if (this.disposed) return
      // 保留在途导入中已提交的版本；取消时也不能退回操作前的陈旧快照。
      this.snapshot = { state: this.describe(state), task: this.snapshot.task }
      if (!this.operation) this.post(this.snapshot)
    })
  }

  private describe(state: AddonResourceState) {
    return { ...state, customSourceId: this.session.customSourceId,
      versions: state.versions.map(v => ({ ...v, sources: this.session.sources(v) })) }
  }

  dispose(): void {
    this.disposed = true
    this.subscription.dispose()
    this.operation?.abort()
  }

  async run(command: SettingsResourceCommand): Promise<void> {
    if (command.action === 'cancel') {
      const task = this.snapshot.task
      if (task && (task.action === 'download' || task.action === 'import') &&
          task.resource === command.resource && task.version === command.version) this.operation?.abort()
      return
    }
    if (this.operation) return
    if (command.action !== 'check' && !this.snapshot.state?.versions.some(v =>
      v.resource === command.resource && v.version === command.version)) return
    const controller = this.operation = new AbortController()
    const { manager } = this.session
    const execute = () => {
      if (command.action === 'check') return manager.check()
      const { resource, version, action } = command
      const target = { resource, version }
      const options: AddonResourceTask = {
        signal: controller.signal,
        onProgress: ({ completed, total }) => {
          if (this.disposed || this.operation !== controller) return
          this.snapshot = { state: this.snapshot.state, task: { ...target, action, completed, total } }
          this.post(this.snapshot)
        },
      }
      this.snapshot = { state: this.snapshot.state, task: { ...target, action } }
      this.post(this.snapshot)
      switch (action) {
        case 'download': return manager.download(target, { ...options, source: command.source })
        case 'import': return manager.importZip(options)
        case 'remove': return this.session.remove(target, options)
        case 'open': return manager.openDirectory(target)
        case 'select': return manager.select(target)
      }
    }
    const result = await execute()
    this.operation = undefined
    if (this.disposed) return
    this.snapshot = { state: result.ok ? this.describe(result.value) : this.snapshot.state }
    if (!result.ok && result.reason !== 'cancelled') {
      this.snapshot.error = { reason: result.reason, resource: command.action === 'check' ? undefined : command.resource }
    }
    this.post(this.snapshot)
  }
}
