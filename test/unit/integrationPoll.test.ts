import { afterEach, expect, it, vi } from 'vitest'
import { createPoll } from '../integration/suite/poll'

afterEach(() => vi.useRealTimers())

it('首次同步检查，短响应不等 150ms，不把 false、0 或 null 当作未就绪', async () => {
  vi.useFakeTimers()
  const poll = createPoll(20000)
  for (const value of [false, 0, null]) {
    const start = Date.now()
    const read = vi.fn().mockResolvedValueOnce(undefined).mockResolvedValue(value)
    const pending = poll('短响应', read)
    await vi.runAllTimersAsync()
    expect(await pending).toBe(value)
    expect(read).toHaveBeenCalledTimes(2)
    expect(Date.now() - start).toBeLessThanOrEqual(20)
  }
})

it('慢响应退避至原始节拍，超时保留诊断，自定义上限不被延长', async () => {
  vi.useFakeTimers()
  const start = Date.now()
  const times: number[] = []
  const read = () => { times.push(Date.now() - start); return undefined }
  const diagnostic = vi.fn(async () => '缺失证据')
  const pending = createPoll(30000)('慢请求', read, 1000, diagnostic)
  const assertion = expect(pending).rejects.toThrow('等待超时：慢请求；缺失证据')
  await vi.runAllTimersAsync()
  await assertion
  expect(times[0]).toEqual(0)
  expect(times.at(-1)).toEqual(1000)
  expect(times[6] - times[5]).toBe(150)
  expect(diagnostic).toHaveBeenCalledTimes(1)
})

it('读到异常立即失败，不重试断言；稳定采样可显式保持原间隔', async () => {
  vi.useFakeTimers()
  const read = vi.fn(() => { throw new Error('原始断言') })
  await expect(createPoll(30000)('检查', read)).rejects.toThrow('原始断言')
  expect(read).toHaveBeenCalledTimes(1)
  const start = Date.now()
  const stable = createPoll(20000, 150)('稳定', () => Date.now() > start ? true : undefined)
  await vi.runAllTimersAsync()
  expect(await stable).toBe(true)
  expect(Date.now() - start).toBe(150)
})
