import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mkdtemp, mkdir, realpath, rename, rm, symlink, writeFile } from 'node:fs/promises'
import { join, delimiter } from 'node:path'
import { tmpdir } from 'node:os'
import { AddonToolSession } from '../../src/host/addons/addonTools'

const program = process.platform === 'win32' ? 'draw.exe' : 'draw'

describe('#801 只从执行机检查已登记的工具，不运行候选', () => {
  const values = new Map<string, unknown>()
  let root: string
  let first: string
  let second: string
  const reveal = vi.fn(async (_path: string) => {})
  const write = vi.fn(async (key: string, value: unknown) => { values.set(key, value) })
  const start = (addonId = 'fixture.a', remote = false, host = 'one') =>
    new AddonToolSession(addonId, {
      host, remote, identity: JSON.stringify([remote, host]), reveal,
      get: key => values.get(key), update: write,
      blockedRoots: () => [join(root, 'project')],
      path: () => ['.', '', join(root, 'project'), first, join(root, 'alias'), first, second].join(delimiter),
    }, vi.fn())
  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'vsidian-tool-'))
    first = join(root, 'draw-1.8.2', 'bin')
    second = join(root, '2026', 'bin')
    for (const dir of [join(root, 'project'), first, second]) await mkdir(dir, { recursive: true })
    await symlink(join(root, 'project'), join(root, 'alias'), 'junction')
    await writeFile(join(root, 'project', program), 'untrusted', { mode: 0o755 })
    await writeFile(join(first, 'draw.cmd'), 'wrapper', { mode: 0o755 })
  })
  afterEach(async () => {
    values.clear()
    vi.clearAllMocks()
    await rm(root, { recursive: true, force: true })
  })

  it('只检测绝对 PATH 项；不读工作区或其链接、命令字符串、脚本和重复候选', async () => {
    const session = start()
    for (const bad of ['../draw', 'draw --version', 'draw.cmd', 'draw.exe', '']) expect(session.manager.register(bad)).toBe(false)
    expect(session.manager.register('draw')).toBe(true)
    expect(session.manager.register('draw')).toBe(false)
    const detect = () => session.run({ tool: 'draw', action: 'detect' }, () => true)
    expect(await detect()).toMatchObject({ candidates: [], state: { status: 'unconfigured' } })
    await writeFile(join(first, program), 'one', { mode: 0o755 })
    expect((await detect()).candidates).toEqual([{ path: join(first, program), versionHint: '1.8.2' }])
    await writeFile(join(second, program), 'two', { mode: 0o755 })
    expect((await detect()).candidates).toEqual([
      { path: join(first, program), versionHint: '1.8.2' }, { path: join(second, program), versionHint: '2026' },
    ])
    expect(await session.resolve('draw')).toBeUndefined()
    expect(write).not.toHaveBeenCalled()
  })

  it('手填须为实际程序；按执行机、组件、工具隔离，重查不查找替代路径，文件被换后不复用', async () => {
    const session = start()
    const changes = vi.fn()
    session.manager.onChanged(changes)
    session.manager.register('draw')
    const path = join(root, program)
    const save = (path: string) => session.run({ tool: 'draw', action: 'save', path }, () => true)
    await writeFile(path, 'manual', { mode: 0o755 })
    for (const bad of [program, path + ' --help', join(first, 'draw.cmd'), join(first, program),
      join(root, 'project', program), join(root, 'alias', program)]) expect(await save(bad)).toMatchObject({ error: 'invalid' })
    expect(write).not.toHaveBeenCalled()
    expect(await save(path)).toMatchObject({ state: { tool: 'draw', status: 'available', path } })
    expect(changes).toHaveBeenCalledWith(expect.objectContaining({ path, status: 'available' }))
    const original = await session.resolve('draw')
    expect(original).toMatchObject({ path, realPath: expect.any(String), identity: expect.any(String) })
    expect(await session.resolve('other')).toBeUndefined()
    await session.run({ tool: 'draw', action: 'open' }, () => true)
    expect(reveal).toHaveBeenCalledWith(path)
    const restarted = start()
    restarted.manager.register('draw')
    expect(await restarted.resolve('draw')).toEqual(original)
    for (const machine of [start('fixture.b'), start('fixture.a', true), start('fixture.a', true, 'two')]) {
      machine.manager.register('draw')
      expect(await machine.manager.check('draw')).toMatchObject({ status: 'unconfigured' })
    }
    await writeFile(join(first, program), 'automatic', { mode: 0o755 })
    await rename(path, path + '.old')
    expect(await session.manager.check('draw')).toMatchObject({ status: 'unavailable', path })
    await writeFile(path, 'replacement', { mode: 0o755 })
    expect(await session.manager.check('draw')).toMatchObject({ status: 'changed', path })
    expect(await session.resolve('draw')).toBeUndefined()
    expect(write).toHaveBeenCalledTimes(1)
    expect(await save(path)).toMatchObject({ state: { status: 'available' } })
    expect((await session.resolve('draw'))?.identity).not.toEqual(original?.identity)
  })

  it('复核期间另一窗口更换机器配置，原检查结果不再交给调用者', async () => {
    const session = start()
    session.manager.register('draw')
    const path = join(first, program)
    await writeFile(path, 'one', { mode: 0o755 })
    await session.run({ action: 'save', tool: 'draw', path }, () => true)
    const reading = session.resolve('draw')
    values.set(write.mock.calls[0][0], { path: join(second, program) })
    expect(await reading).toBeUndefined()
  })
  it('动态清单只从已核验的路径派生，与固定项一起进入私有副本和程序身份', async () => {
    const session = start()
    const path = join(first, program)
    await writeFile(path, 'draw', { mode: 0o755 })
    for (const file of ['base', 'one', 'two']) await writeFile(join(first, file), file)
    let extra = ['one']
    const resolve = vi.fn(async () => extra)
    expect(session.manager.registerDynamic?.('draw', { args: [], runtime: ['base'] }, resolve)).toBe(true)
    expect(await session.program('draw')).toBeUndefined()
    expect(resolve).not.toHaveBeenCalled()
    await session.run({ action: 'save', tool: 'draw', path }, () => true)
    expect(resolve).toHaveBeenCalledWith(path, true)
    const before = await session.program('draw')
    expect(resolve).toHaveBeenLastCalledWith(path, false)
    extra[0] = 'two'
    expect(before?.profile.runtime).toEqual(['base', 'one'])
    const after = await session.program('draw')
    expect(after?.profile.runtime).toEqual(['base', 'two'])
    expect(after?.runtimeIdentity).not.toEqual(before?.runtimeIdentity)
    for (extra of [['../..//secret'], ['../../project/' + program], Array(4096).fill('one'), ['missing']]) {
      expect(await session.program('draw')).toBeUndefined()
    }
    resolve.mockRejectedValueOnce(new Error('inventory'))
    expect(await session.program('draw')).toBeUndefined()
  })

  it.each(['reject', 'oversize', 'unsafe', 'same-path', 'invalid-save'])('旧清单复查迟到失败（%s）仅在成功保存后过期', async failure => {
    const session = start()
    const paths = [join(first, program), join(second, program)]
    for (const path of paths) await writeFile(path, 'draw', { mode: 0o755 })
    const save = (path: string) => session.run({ action: 'save', tool: 'draw', path }, () => true)
    const discover = vi.fn(async (): Promise<string[]> => [])
    session.manager.registerDynamic!('draw', { args: [] }, discover)
    await save(paths[0])
    const changed = vi.fn()
    session.manager.onChanged(changed)
    let started!: () => void, finish!: () => void
    const pending = new Promise<void>(resolve => { started = resolve })
    discover.mockImplementationOnce(async () => {
      started()
      await new Promise<void>(resolve => { finish = resolve })
      if (failure !== 'oversize' && failure !== 'unsafe') throw Error('old installation')
      return failure === 'oversize' ? Array(4097).fill('x') : ['unsafe/../file']
    })
    const checking = session.run({ tool: 'draw', action: 'check' }, () => true)
    await pending
    const target = failure === 'same-path' ? paths[0] : paths[1]
    const saved = await save(failure === 'invalid-save' ? join(root, 'missing', program) : target)
    finish()
    const late = await checking
    if (failure === 'invalid-save') {
      expect(saved.error).toBe('invalid')
      expect(late.state).toMatchObject({ path: paths[0], status: 'unavailable' })
      expect(changed).toHaveBeenCalledExactlyOnceWith(late.state)
    } else {
      expect(saved.state).toMatchObject({ path: target, status: 'available' })
      expect(late.state).toBeUndefined()
      expect(changed).toHaveBeenCalledExactlyOnceWith(saved.state)
      expect((await session.manager.check('draw'))?.status).toBe('available')
    }
  })

  it('#802 只有固定执行配置可调用，安装文件更换、跨根或链接均不能沿用旧授权', async () => {
    const session = start()
    const path = join(first, program)
    const library = join(first, 'engine.dll')
    await writeFile(path, 'manual', { mode: 0o755 })
    await writeFile(library, 'library')
    const profile = { args: ['--draw'], runtime: ['engine.dll'] }
    expect(session.manager.register('draw', profile)).toBe(true)
    await session.run({ action: 'save', tool: 'draw', path }, () => true)
    profile.args[0] = 'changed'
    profile.runtime[0] = 'changed'
    const before = await session.program('draw')
    expect(before?.profile.args).toEqual(['--draw'])
    await writeFile(library, 'library2')
    expect((await session.program('draw'))?.runtimeIdentity).not.toEqual(before?.runtimeIdentity)
    await rm(library)
    await symlink(join(root, 'project', program), library)
    expect(await session.program('draw')).toBeUndefined()
    const escaped = start()
    escaped.manager.register('draw', { args: [], runtime: ['../../project/' + program] })
    expect(await escaped.program('draw')).toBeUndefined()
  })

  it('#802 已保存路径和安装文件分开报告；补齐依赖后复查即可恢复，不需要重新保存或批准', async () => {
    const session = start()
    const path = join(first, program)
    await writeFile(path, 'draw', { mode: 0o755 })
    session.manager.register('draw', { args: [], runtime: ['draw.sty'] })
    const result = await session.run({ action: 'save', tool: 'draw', path }, () => true)
    expect(result.state).toMatchObject({ path, status: 'available', missingRuntime: 'draw.sty' })
    expect(await session.manager.check('draw')).toEqual(result.state)
    expect(await session.program('draw')).toBeUndefined()
    await writeFile(join(first, 'draw.sty'), 'loaded')
    const checked = await session.run({ action: 'check', tool: 'draw' }, () => true)
    expect(checked.state).toMatchObject({ path, status: 'available' })
    expect(checked.state).not.toHaveProperty('missingRuntime')
    expect(await session.program('draw')).toMatchObject({ path })
    expect(write).toHaveBeenCalledOnce()
  })
  it('多调用名程序保留调用入口和真实文件，目标重定向到工作区时拒绝', async () => {
    const session = start()
    session.manager.register('draw')
    const path = join(first, program)
    const realPath = join(first, process.platform === 'win32' ? 'engine.exe' : 'engine')
    await writeFile(realPath, 'engine', { mode: 0o755 })
    await symlink(realPath, path)
    expect(await session.run({ action: 'save', tool: 'draw', path }, () => true)).toMatchObject({ state: { status: 'available' } })
    expect(await session.resolve('draw')).toMatchObject({ path, realPath: await realpath(realPath) })
    await rm(path)
    await symlink(join(root, 'project', program), path)
    expect(await session.resolve('draw')).toBeUndefined()
    if (process.platform === 'win32') return
    await rm(path)
    await writeFile(path, 'engine', { mode: 0o644 })
    expect(await session.run({ action: 'save', tool: 'draw', path }, () => true)).toMatchObject({ error: 'invalid' })
  })

  it('关闭页、过期组件、未登记、保存失败均不改旧值', async () => {
    const session = start()
    const path = join(first, program)
    await writeFile(path, 'one', { mode: 0o755 })
    const save = { action: 'save', tool: 'draw', path } as const
    expect(await session.run(save, () => true)).toMatchObject({ error: 'unknown' })
    session.manager.register('draw')
    let current = true
    const pending = session.run(save, () => current)
    current = false
    await pending
    expect(write).not.toHaveBeenCalled()
    write.mockRejectedValueOnce(new Error('permission denied'))
    expect(await session.run(save, () => true)).toMatchObject({ error: 'failed' })
    expect(await session.manager.check('draw')).toMatchObject({ status: 'unconfigured' })
    const late = session.run(save, () => true)
    session.dispose()
    await late
    expect(session.manager.register('other')).toBe(false)
    expect(await session.resolve('draw')).toBeUndefined()
    expect(write).toHaveBeenCalledTimes(1)
  })
})
