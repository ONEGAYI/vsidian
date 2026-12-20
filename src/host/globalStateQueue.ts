import type { ExtensionContext } from 'vscode'

/**
 * VS Code 1.82.3 在 update 时先改内存，稍后发送整份 Memento。上一笔的整表
 * 广播可能覆盖下一笔尚未发送的值，因此同一激活实例的所有键必须共用一条队列。
 * 不修改冻结的宿主上下文，也不串行化独立的 workspaceState。
 */
export function withSerializedGlobalState(host: ExtensionContext) {
  const storage = host.globalState
  let tail = Promise.resolve()
  // 保留 update 后同步 get/keys 的语义（如附加组件连续修改启用偏好）。
  // 只暂存每个键最新的待写值；完成后仍从宿主读取，接收外部变更。
  const pending = new Map<string, { value: unknown }>()
  const globalState: ExtensionContext['globalState'] = {
    get<T>(key: string, fallback?: T) {
      const entry = pending.get(key)
      if (!entry) return storage.get(key, fallback)
      return entry.value === undefined ? fallback : entry.value as T
    },
    keys() {
      const keys = new Set(storage.keys())
      for (const [key, entry] of pending) {
        if (entry.value === undefined) keys.delete(key)
        else keys.add(key)
      }
      return [...keys]
    },
    setKeysForSync: keys => storage.setKeysForSync(keys),
    update(key, value) {
      const entry = { value }
      pending.set(key, entry)
      const write = tail.then(async () => {
        try {
          await storage.update(key, value)
        } finally {
          if (pending.get(key) === entry) pending.delete(key)
        }
      })
      // 失败回传给本次调用方，但不能使后续写入跟着失败。
      tail = write.catch(() => {})
      return write
    },
  }
  const context: ExtensionContext = Object.create(host, { globalState: { value: globalState, enumerable: true } })
  // 上游设置服务可能还要提交后续保存或补写。先在队列外等它完成，再取
  // 最新队尾；把等待本身串进 tail 会与上游的 update 互等。
  async function drain(producer?: { drainWrites(): Promise<void> }): Promise<void> {
    if (producer) await producer.drainWrites()
    await tail
  }
  return { context, drain }
}
