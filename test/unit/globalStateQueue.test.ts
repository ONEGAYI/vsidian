import { expect, it, vi } from 'vitest'
import type { ExtensionContext } from 'vscode'
import { withSerializedGlobalState } from '../../src/host/globalStateQueue'
import { SettingsService, SETTINGS_STORAGE_KEY } from '../../src/host/settingsService'
import { PRODUCTION_SETTING_DEFINITIONS } from '../../src/shared/settings'

function fixture() {
  const values = new Map<string, unknown>()
  const update = vi.fn(async (key: string, value: unknown) => {
    if (value === undefined) values.delete(key)
    else values.set(key, value)
  })
  const raw = {
    update, keys: () => [...values.keys()], setKeysForSync: vi.fn(),
    get: (key: string, fallback?: unknown) => values.has(key) ? values.get(key) : fallback,
  }
  const host = Object.freeze({ globalState: raw, workspaceState: {}, subscriptions: [] }) as unknown as ExtensionContext
  return { values, raw, host, ...withSerializedGlobalState(host) }
}

it('启动时 Callout 整表广播不能抹掉并发保存的 PDF 浏览器路径', async () => {
  const { context, values, raw } = fixture()
  const settings = new SettingsService(context.globalState, PRODUCTION_SETTING_DEFINITIONS)
  const defaults = 'vsidian.callouts.defaults.v1'
  const patch = { 'pdfExport.browserPath': '/usr/bin/google-chrome' }
  // 1.82.3：前一笔发出的快照在下一次调度发送前回放，可能覆盖已更新的内存。
  let broadcast!: () => void
  raw.update.mockImplementationOnce(async (key, value) => {
    values.set(key, value)
    const snapshot = new Map(values)
    await new Promise<void>(resolve => { broadcast = resolve })
    values.clear()
    for (const [k, v] of snapshot) values.set(k, v)
  })
  const first = context.globalState.update(defaults, { note: 'addon' })
  const saved = settings.apply(patch)
  await Promise.resolve() // SettingsService 的 overlay 写入已入队
  broadcast()
  await first
  expect(await saved).toMatchObject({ ok: true, values: patch })
  expect(values.get(SETTINGS_STORAGE_KEY)).toEqual(patch)
  expect(values.get(defaults)).toEqual({ note: 'addon' })
})

it('按激活实例隔离；排队中立即可读最新值及删除，停用等待最后一笔', async () => {
  const { context, host, raw, drain, values } = fixture()
  const { globalState: state } = context
  expect(context.workspaceState).toBe(host.workspaceState)
  expect(context.subscriptions).toBe(host.subscriptions)
  let release!: () => void
  const held = new Promise<void>(resolve => { release = resolve })
  raw.update.mockReturnValueOnce(held)
  const first = state.update('busy', 1)
  const next = state.update('prefs', 2)
  const last = state.update('prefs', 3)
  expect(state.get('prefs')).toBe(3)
  expect(state.keys()).toContain('prefs')
  const removed = state.update('busy', undefined)
  expect(state.get('busy', 'unset')).toBe('unset')
  expect(state.keys()).not.toContain('busy')
  const other = fixture()
  await other.context.globalState.update('prefs', 4)
  expect(other.values.get('prefs')).toBe(4)
  expect(raw.update).toHaveBeenCalledTimes(1)
  const done = drain()
  release()
  await done
  expect(raw.update.mock.calls).toEqual([['busy', 1], ['prefs', 2], ['prefs', 3], ['busy', undefined]])
  expect(values.get('prefs')).toBe(3)
  await Promise.all([first, next, last, removed])
  values.set('prefs', 5)
  expect(state.get('prefs')).toBe(5)
  state.setKeysForSync(['prefs'])
  expect(raw.setKeysForSync).toHaveBeenCalledWith(['prefs'])
})

it('拒绝只回给发起者，不残留待写值，不阻塞后续键', async () => {
  const { context: { globalState: state }, raw, values } = fixture()
  raw.update.mockRejectedValueOnce(new Error('storage failed'))
  const failed = state.update('bad', 1)
  const next = state.update('good', 2)
  await expect(failed).rejects.toThrow('storage failed')
  expect(state.get('bad')).toBeUndefined()
  await next
  expect(values.get('good')).toBe(2)
})
