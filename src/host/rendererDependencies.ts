import { watch } from 'node:fs'
import * as path from 'node:path'
import { IMAGE_EVENT_DEBOUNCE_MS, IMAGE_VERIFY_INTERVAL_MS } from '../shared/imageRefresh'
import { REFERENCE_MAX_BYTES, type AddonRendererDependencyChange } from '../shared/rendererReferences'
import { readResourceSnapshot } from './resourceSnapshot'

/** 仅宿主持有。版本来自交付字节时的同一文件句柄，current 复查来源及持续授权。 */
export interface RendererDependency {
  source: string
  target: string
  version: string
  current(): boolean
  reopen?(): Promise<void>
}

type Change = AddonRendererDependencyChange['kind']
type Watch = (directory: string, event: (name: string | null) => void) => () => void

const watchDirectory: Watch = (directory, event) => {
  // 非递归监听父目录，保留原子替换及删除后的重建事件。不枚举目录。
  try {
    const watcher = watch(directory, (_type, file) => event(file?.toString() ?? null))
    watcher.on('error', () => {
      watcher.close()
      event(null)
    })
    return () => watcher.close()
  } catch {
    // 文件系统不支持监听时，仍可在唤醒和周期核验时检查已读文件。
    return () => {}
  }
}

interface Subscription {
  dependency: RendererDependency
  group: Directory
  notify(change: Change): void
  dispose(): void
  version: string | undefined
  failure?: 'deleted' | 'inaccessible'
  event: boolean
  timer?: ReturnType<typeof setTimeout>
  running?: Promise<void>
}

interface Directory {
  path: string
  stop?(): void
  subscriptions: Set<Subscription>
}

/** 每页按目录共享事件源，按来源和授权各自核验。与图片一样：精确事件优先，
 * 唤醒和定时检查只看元数据及可读状态，不让一次断连变成一轮删除。 */
export class RendererDependencies {
  private readonly directories = new Map<string, Directory>()
  private timer?: ReturnType<typeof setInterval>
  private visible = true

  constructor(private readonly start: Watch = watchDirectory) {}

  listen(dependency: RendererDependency, notify: (change: Change) => void): { dispose(): void; ready: Promise<void> } {
    const directory = path.dirname(dependency.target)
    const group: Directory = this.directories.get(directory) ?? { path: directory, subscriptions: new Set() }
    this.directories.set(directory, group)
    const item: Subscription = {
      dependency, group, notify, event: false, version: dependency.version,
      dispose: () => {
        if (!group.subscriptions.delete(item)) return
        clearTimeout(item.timer)
        if (group.subscriptions.size) return
        group.stop?.()
        this.directories.delete(directory)
        this.syncTimer()
      },
    }
    group.subscriptions.add(item)
    this.syncTimer()
    // 订阅可能晚于读取：立即与原始快照比对，不能把订阅时的文件当作原版。
    return { dispose: item.dispose, ready: this.check(item) }
  }

  private observe(group: Directory): void {
    group.stop ??= this.start(group.path, name => {
      for (const item of group.subscriptions) {
        if (name !== null) {
          if (path.relative(item.dependency.target, path.join(group.path, name))) continue
          item.event = true
        }
        if (!this.visible) continue
        clearTimeout(item.timer)
        item.timer = setTimeout(() => { void this.check(item) }, IMAGE_EVENT_DEBOUNCE_MS)
      }
    })
  }

  async setVisible(visible: boolean): Promise<void> {
    if (this.visible === visible) return
    this.visible = visible
    this.syncTimer()
    if (visible) await this.verify()
  }

  private syncTimer(): void {
    if (!this.visible || this.directories.size === 0) {
      clearInterval(this.timer)
      this.timer = undefined
    } else {
      this.timer ??= setInterval(() => { void this.verify() }, IMAGE_VERIFY_INTERVAL_MS)
    }
  }

  async verify(): Promise<void> {
    for (const group of this.directories.values()) {
      for (const item of group.subscriptions) await this.check(item)
    }
  }

  private async check(item: Subscription): Promise<void> {
    if (item.running) await item.running
    if (!this.visible || item.running) return
    const { dependency, group } = item
    if (group.subscriptions.has(item) && !dependency.current() && dependency.reopen) {
      await dependency.reopen()
      if (!this.visible || item.running) return
    }
    const active = () => group.subscriptions.has(item) && dependency.current()
    if (!active()) return item.dispose()
    const event = item.event
    item.event = false
    const probe = readResourceSnapshot(dependency.source, dependency.target, active, REFERENCE_MAX_BYTES,
      { rejectHardLinks: true, verifyOnly: () => this.observe(group) })
    item.running = probe.then(result => {
      if (!active()) return item.dispose()
      if (!this.visible) {
        item.event ||= event
        return
      }
      if (result.status === 'allowed') {
        if (!event && item.version === result.version) return
        item.version = result.version
        item.failure = undefined
        item.notify('changed')
      } else {
        const failure = result.status === 'not-found' ? 'deleted' : 'inaccessible'
        if (item.failure === failure) return
        item.version = undefined
        item.failure = failure
        item.notify(failure)
      }
    }).finally(() => { item.running = undefined })
    await item.running
  }
}
