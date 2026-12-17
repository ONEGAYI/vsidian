// 只对尚未就绪（undefined）的观测退避。断言、命令错误与显式失败均原样传播。
// 先按一帧的量级探测；持续未就绪时恢复原 150ms 节拍，不对慢机持续施压。
export function createPoll(defaultTimeoutMs: number, firstDelayMs = 16) {
  return async function poll<T>(
    label: string,
    read: () => T | undefined | Promise<T | undefined>,
    timeoutMs = defaultTimeoutMs,
    diagnose?: () => Promise<string>,
  ): Promise<T> {
    const deadline = Date.now() + timeoutMs
    let delay = firstDelayMs
    for (;;) {
      const value = await read()
      if (value !== undefined) return value
      const remaining = deadline - Date.now()
      if (remaining <= 0) {
        const detail = diagnose ? await diagnose().catch(() => '诊断失败') : ''
        throw new Error(`等待超时：${label}${detail ? `；${detail}` : ''}`)
      }
      await new Promise(resolve => setTimeout(resolve, Math.min(remaining, delay)))
      delay = Math.min(150, delay * 2)
    }
  }
}
