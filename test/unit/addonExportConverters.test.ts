import { afterEach, describe, expect, it, vi } from 'vitest'
import { AddonExportConverterService } from '../../src/host/addons/addonExportConverters'
import {
  isValidAddonExportConverterId,
  validateAddonExportConverterDeclaration,
  type AddonExportConvertRequest,
  type AddonExportConverterDeclaration,
  type AddonExportConverterSession,
} from '../../src/shared/addonExportApi'
import { t } from '../../src/shared/i18n'

const codeRequest: AddonExportConvertRequest = {
  target: { kind: 'code-fence', language: 'Mermaid', info: 'Mermaid title=demo', source: 'graph TD; A-->B', notePath: '/vault/a.md' },
  format: 'svg', theme: 'light',
}
const embedRequest: AddonExportConvertRequest = {
  target: { kind: 'embed-file', fsPath: '/vault/drawing.md', relPath: 'drawing.md', ext: '.md', text: '# Excalidraw', detectedKind: 'excalidraw' },
  format: 'svg', theme: 'dark',
}
const success = (alt: string, format: 'svg' | 'png' = 'svg') =>
  ({ ok: true, format, bytes: new Uint8Array([1]), alt } as const)
const fence = (alt: string): AddonExportConverterDeclaration => ({
  id: 'mermaid', title: alt, kind: 'code-fence', languages: ['mermaid'], formats: ['svg'],
  createSession: () => ({ convert: async () => success(alt), dispose() {} }),
})
const embed = (alt: string, matches: NonNullable<AddonExportConverterDeclaration['matches']>): AddonExportConverterDeclaration =>
  ({ ...fence(alt), id: 'drawing', kind: 'embed-file', matches })

afterEach(() => vi.useRealTimers())

describe('转换器声明校验', () => {
  it('接受稳定的小写 ID（1 到 64 个字符）和两种声明', () => {
    expect(['a', '3.svg_png-render', 'x'.repeat(64)].every(isValidAddonExportConverterId)).toBe(true)
    expect(['', 'A', '.hidden', 'a/b', 'x'.repeat(65)].some(isValidAddonExportConverterId)).toBe(false)
    expect(validateAddonExportConverterDeclaration(fence('addon'))).toBe(true)
    expect(validateAddonExportConverterDeclaration(embed('drawing', () => true))).toBe(true)
  })
  it('#806 预检仅允许围栏转换器以回调形式声明', () => {
    expect(validateAddonExportConverterDeclaration({ ...fence('ok'), preflight: () => ({}) })).toBe(true)
    expect(validateAddonExportConverterDeclaration({ ...fence('bad'), preflight: true })).toBe(false)
    expect(validateAddonExportConverterDeclaration({ ...embed('drawing', () => true), preflight: () => ({}) })).toBe(false)
  })

  it('拒绝不合法的字段、不完整数组与不匹配的类型', () => {
    const good = fence('addon')
    for (const bad of [
      null, 'converter', { ...good, id: 123 }, { ...good, title: '  ' },
      { ...good, kind: 'file' }, { ...good, languages: undefined }, { ...good, languages: [] },
      { ...good, languages: ['Mermaid'] }, { ...good, languages: ['mermaid', 'mermaid'] },
      { ...good, languages: [''] }, { ...good, languages: Array(1) },
      { ...good, kind: 'embed-file' }, { ...good, kind: 'embed-file', matches: true },
      { ...good, formats: ['pdf'] }, { ...good, formats: [] }, { ...good, formats: ['svg', 'svg'] },
      { ...good, formats: Array(1) }, { ...good, createSession: 'renderer' },
    ]) {
      expect(validateAddonExportConverterDeclaration(bad)).toBe(false)
    }
  })

  it('只有嵌入转换器可声明去重的小写文件后缀', () => {
    const declaration = embed('drawing', () => true)
    expect(validateAddonExportConverterDeclaration({ ...declaration, extensions: ['.excalidraw.md', '.model'] })).toBe(true)
    for (const extensions of [[], ['.MD'], ['md'], ['.md '], ['.my model'], ['.md', '.md'], [42], ['.a/b'], ['.']]) {
      expect(validateAddonExportConverterDeclaration({ ...declaration, extensions })).toBe(false)
    }
    expect(validateAddonExportConverterDeclaration({ ...fence('addon'), extensions: ['.md'] })).toBe(false)
  })
})

describe('注册与选择', () => {
  it('按声明预筛路径和各自的匹配器，多段后缀忽略大小写', async () => {
    const service = new AddonExportConverterService()
    const other = vi.fn(() => true)
    expect(service.mightMatchEmbedPath('/vault/a.model')).toBe(false)
    service.registerAddonConverter('other', { ...embed('other', other), extensions: ['.model'] })
    service.registerAddonConverter('excalidraw', { ...embed('excalidraw', () => true), extensions: ['.excalidraw.md'] })
    expect(service.mightMatchEmbedPath('/vault/Sub/Board.EXCALIDRAW.MD')).toBe(true)
    expect(service.mightMatchEmbedPath('/vault/Sub/Board.md')).toBe(false)
    expect(service.mightMatchEmbedPath('/vault/Sub/Board.excalidraw.md.png')).toBe(false)
    const pool = service.createExecutionPool({ signal: new AbortController().signal })
    const target = { ...embedRequest.target, fsPath: '/vault/Sub/Board.EXCALIDRAW.MD' }
    const result = await pool.convert({ ...embedRequest, target })
    expect(result).toMatchObject(success('excalidraw'))
    expect(other).not.toHaveBeenCalled()
    await pool.dispose()
  })

  it('不解码未限后缀的转换器遇到的普通二进制，但允许组件明确声明之', () => {
    const service = new AddonExportConverterService()
    service.registerAddonConverter('default', embed('wildcard', () => true))
    for (const extension of ['PNG', 'svg', 'mp4', 'pdf', 'bin', 'woff2', 'zip', 'exe']) {
      expect(service.mightMatchEmbedPath('/vault/file.' + extension)).toBe(false)
    }
    expect(service.mightMatchEmbedPath('/vault/file.custom')).toBe(true)
    service.registerAddonConverter('explicit', { ...embed('explicit', () => true), extensions: ['.svg'] })
    expect(service.mightMatchEmbedPath('/vault/file.SVG')).toBe(true)
  })

  it('同组件重复或无效登记是 no-op；最近的组件覆盖内置，释放按登记身份生效', async () => {
    const service = new AddonExportConverterService()
    service.registerBuiltinConverter(fence('builtin'))
    const older = service.registerAddonConverter('first', fence('first'))
    const newer = service.registerAddonConverter('second', fence('second'))
    service.registerAddonConverter('second', fence('duplicate')).dispose()
    service.registerAddonConverter('third', { ...fence('invalid'), formats: [] }).dispose()
    const pool = service.createExecutionPool({ signal: new AbortController().signal })
    try {
      expect(await pool.convert(codeRequest)).toMatchObject(success('second'))
      newer.dispose()
      newer.dispose()
      expect(await pool.convert(codeRequest)).toMatchObject(success('first'))
      service.clearAddon('first')
      expect(await pool.convert(codeRequest)).toMatchObject(success('builtin'))
      service.registerAddonConverter('first', fence('fresh'))
      older.dispose()
      expect(await pool.convert(codeRequest)).toMatchObject(success('fresh'))
    } finally {
      await pool.dispose()
    }
  })

  it('嵌入按登记顺序接管，匹配抛错撤回整组件但继续找下一家', async () => {
    const service = new AddonExportConverterService()
    const failure = new Error('match')
    const skipAfterFault = vi.fn(() => true)
    const last = vi.fn(() => true)
    const onAddonFault = vi.fn()
    service.registerAddonConverter('skip', embed('skip', () => false))
    service.registerAddonConverter('broken', embed('broken', () => { throw failure }))
    service.registerAddonConverter('broken', { ...embed('same-addon', skipAfterFault), id: 'second' })
    service.registerAddonConverter('match', embed('winner', (target) => target.detectedKind === 'excalidraw'))
    service.registerAddonConverter('last', embed('last', last))
    const pool = service.createExecutionPool({ signal: new AbortController().signal, onAddonFault })
    try {
      expect(await pool.convert(embedRequest)).toMatchObject(success('winner'))
      expect(await pool.convert(embedRequest)).toMatchObject(success('winner'))
      expect(onAddonFault).toHaveBeenCalledExactlyOnceWith('broken', 'matches', failure)
      expect(skipAfterFault).not.toHaveBeenCalled()
      expect(last).not.toHaveBeenCalled()
    } finally {
      await pool.dispose()
    }
  })
})

describe('导出执行池', () => {
  it('#807 预览可在池释放后单独复核同一登记；替代提供者和注销都会使旧图失效', async () => {
    const service = new AddonExportConverterService()
    const handle = service.registerAddonConverter('plot', { ...fence('plot'), preflight: () => ({}) })
    const pool = service.createExecutionPool({ signal: new AbortController().signal })
    if (codeRequest.target.kind !== 'code-fence') throw Error()
    const plan = await pool.preflight({ ...codeRequest, target: codeRequest.target,
      location: { purpose: 'pdf', from: 0, version: 1 } })
    await pool.dispose()
    if (!plan?.ok) throw Error('missing plan')
    expect(plan.current()).toBe(false)
    expect(plan.providerCurrent?.()).toBe(true)
    expect(plan.providerSignal?.aborted).toBe(false)
    service.registerAddonConverter('other', fence('other'))
    expect(plan.providerCurrent?.()).toBe(false)
    handle.dispose()
    expect(plan.providerSignal?.aborted).toBe(true)
  })
  it('#807 清理会话后不能再转换，但已交付计划仍能复核登记，直至池释放', async () => {
    const service = new AddonExportConverterService()
    const dispose = vi.fn()
    const createSession = vi.fn(() => ({ convert: async () => success('diagram'), dispose }))
    service.registerAddonConverter('plot', { ...fence('plot'), preflight: () => ({}), createSession })
    const pool = service.createExecutionPool({ signal: new AbortController().signal })
    if (codeRequest.target.kind !== 'code-fence') throw Error()
    const request = { ...codeRequest, target: codeRequest.target, location: { purpose: 'markdown', from: 0, version: '1' } as const }
    const plan = await pool.preflight(request)
    if (!plan?.ok) throw Error('missing plan')
    const convert = () => plan.convert({ read: vi.fn(), run: vi.fn() }, new AbortController().signal)
    try {
      expect(await convert()).toMatchObject({ ok: true })
      await pool.finishSessions()
      expect(dispose).toHaveBeenCalledOnce()
      expect(plan.current()).toBe(true)
      expect(await convert()).toMatchObject({ ok: false })
      expect(await pool.preflight(request)).toMatchObject({ ok: false })
      expect(createSession).toHaveBeenCalledOnce()
      service.clearAddon('plot')
      expect(plan.current()).toBe(false)
    } finally { await pool.dispose() }
    expect(dispose).toHaveBeenCalledOnce()
  })
  it('#806 先按选中提供者与实际格式预检，普通转换口不能跳过预检，旧申请不交给重注册的同 ID', async () => {
    const service = new AddonExportConverterService()
    const createSession = vi.fn(() => ({ convert: async () => success('new', 'png'), dispose() {} }))
    const preflight = vi.fn(() => ({ reads: ['../outside.csv'] }))
    const declaration = { ...fence('new'), formats: ['png'] as const, preflight, createSession }
    const old = service.registerAddonConverter('one', declaration)
    const pool = service.createExecutionPool({ signal: new AbortController().signal })
    try {
      expect(await pool.convert(codeRequest)).toMatchObject({ ok: false })
      const location = { purpose: 'pdf', version: 3, from: 19 } as const
      const plan = await pool.preflight({ ...codeRequest, target: { ...codeRequest.target, kind: 'code-fence',
        language: 'chart', info: 'chart', source: 'x', notePath: '/x' }, location })
      expect(plan).toBeUndefined()
      if (codeRequest.target.kind !== 'code-fence') throw Error()
      const request = { ...codeRequest, target: codeRequest.target, location }
      const matched = await pool.preflight(request)
      expect(matched).toMatchObject({ ok: true, addonId: 'one', needs: { reads: ['../outside.csv'] } })
      expect(preflight).toHaveBeenCalledExactlyOnceWith({ ...request, format: 'png' }, expect.any(AbortSignal))
      expect(createSession).not.toHaveBeenCalled()
      old.dispose()
      service.registerAddonConverter('one', declaration)
      if (!matched?.ok) throw Error()
      expect(matched.current()).toBe(false)
      expect(await matched.convert({ read: vi.fn(), run: vi.fn() }, new AbortController().signal)).toMatchObject({ ok: false })
      expect(createSession).not.toHaveBeenCalled()
    } finally { await pool.dispose() }
  })
  it('#806 旧提供者无需预检；预检挂起受本次时限和注销约束，取消不算组件故障', async () => {
    vi.useFakeTimers()
    const fault = vi.fn()
    const service = new AddonExportConverterService(fault)
    service.registerAddonConverter('old', fence('old'))
    const pool = service.createExecutionPool({ signal: new AbortController().signal, timeoutMs: 20 })
    if (codeRequest.target.kind !== 'code-fence') throw Error()
    const request = { ...codeRequest, target: codeRequest.target,
      location: { purpose: 'markdown', from: 0, version: 'v1' } as const }
    expect(await pool.preflight(request)).toBeUndefined()
    const handle = service.registerAddonConverter('new', {
      ...fence('new'), preflight: () => new Promise<never>(() => {}),
    })
    const pending = pool.preflight(request)
    await vi.advanceTimersByTimeAsync(21)
    expect(await pending).toEqual({ ok: false, reason: t('host.addonExportConverterTimeout') })
    const waiting = pool.preflight(request)
    handle.dispose()
    expect(await waiting).toMatchObject({ ok: false })
    expect(fault).not.toHaveBeenCalled()
    expect(await pool.convert(codeRequest)).toMatchObject(success('old'))
    await pool.dispose()
  })
  it('惰性建会话，并发与后续请求都复用；协商首个支持格式，保留目标和主题', async () => {
    const service = new AddonExportConverterService()
    const unused = vi.fn(fence('unused').createSession)
    const convert = vi.fn(async () => success('png provider', 'png'))
    const dispose = vi.fn()
    const createSession = vi.fn(async () => ({ convert, dispose }))
    service.registerBuiltinConverter({ ...fence('unused'), createSession: unused })
    service.registerAddonConverter('preferred', { ...fence('png provider'), formats: ['png'], createSession })
    const pool = service.createExecutionPool({ signal: new AbortController().signal })
    expect(await pool.convert(embedRequest)).toBeUndefined()
    expect(createSession).not.toHaveBeenCalled()
    const pngRequest = { ...codeRequest, format: 'png' } as const
    try {
      const [fallback, direct] = await Promise.all([pool.convert(codeRequest), pool.convert(pngRequest)])
      expect(fallback).toEqual({ ...success('png provider', 'png'), converterId: 'mermaid', providerKey: expect.any(String), fellBackFrom: 'svg' })
      expect(direct).toEqual({ ...success('png provider', 'png'), converterId: 'mermaid', providerKey: expect.any(String) })
      expect(await pool.convert(pngRequest)).toEqual(direct)
      expect(convert).toHaveBeenNthCalledWith(1, pngRequest, expect.any(AbortSignal))
      expect(createSession).toHaveBeenCalledTimes(1)
      expect(unused).not.toHaveBeenCalled()
    } finally {
      await pool.dispose()
    }
    expect(dispose).toHaveBeenCalledTimes(1)
  })

  it('透传局部失败；错误形状、错格式和空字节只令本次失败', async () => {
    const service = new AddonExportConverterService()
    const onAddonFault = vi.fn()
    const results: unknown[] = [
      { ok: false, reason: 'unsupported drawing' },
      undefined, { ok: false }, { ok: true, format: 'svg', bytes: [] },
      { ok: true, format: 'svg', bytes: new Uint8Array() }, success('wrong format', 'png'),
      { ...success('bad alt'), alt: 1 }, success('recovered'),
    ]
    const createSession = vi.fn(() => ({
      convert: async () => results.shift() as Awaited<ReturnType<AddonExportConverterSession['convert']>>,
      dispose() {},
    }))
    const builtin = vi.fn(fence('builtin').createSession)
    service.registerBuiltinConverter({ ...fence('builtin'), createSession: builtin })
    service.registerAddonConverter('preferred', { ...fence('preferred'), createSession })
    const pool = service.createExecutionPool({ signal: new AbortController().signal, onAddonFault })
    try {
      expect(await pool.convert(codeRequest)).toEqual({ ok: false, reason: 'unsupported drawing' })
      for (let i = 0; i < 6; i++) {
        expect(await pool.convert(codeRequest)).toEqual({ ok: false, reason: t('host.addonExportConverterInvalidResult') })
      }
      expect(await pool.convert(codeRequest)).toMatchObject(success('recovered'))
      expect(createSession).toHaveBeenCalledTimes(1)
      expect(builtin).not.toHaveBeenCalled()
      expect(onAddonFault).not.toHaveBeenCalled()
    } finally {
      await pool.dispose()
    }
  })

  it.each(['createSession', 'convert'] as const)('%s 异常暂停组件，当前及后续目标自动回退内置', async phase => {
    const service = new AddonExportConverterService()
    const failure = new Error('render')
    const dispose = vi.fn()
    const onAddonFault = vi.fn()
    service.registerBuiltinConverter(fence('builtin'))
    service.registerAddonConverter('broken', {
      ...fence('broken'),
      createSession: () => {
        if (phase === 'createSession') throw failure
        return { convert: async () => { throw failure }, dispose }
      },
    })
    const pool = service.createExecutionPool({ signal: new AbortController().signal, onAddonFault })
    try {
      expect(await pool.convert(codeRequest)).toMatchObject(success('builtin'))
      expect(onAddonFault).toHaveBeenCalledExactlyOnceWith('broken', phase, failure)
      expect(dispose).toHaveBeenCalledTimes(phase === 'convert' ? 1 : 0)
      expect(await pool.convert(codeRequest)).toMatchObject(success('builtin'))
    } finally {
      await pool.dispose()
    }
  })

  it('尝试下一家第三方；所有可用登记都撤回时返回可记录的失败', async () => {
    const service = new AddonExportConverterService()
    const createSession = vi.fn(() => { throw new Error('broken') })
    const lower = vi.fn(fence('lower').createSession)
    service.registerAddonConverter('lower', { ...fence('lower'), createSession: lower })
    service.registerAddonConverter('higher', { ...fence('higher'), createSession })
    const pool = service.createExecutionPool({ signal: new AbortController().signal })
    expect(await pool.convert(codeRequest)).toMatchObject(success('lower'))
    expect(lower).toHaveBeenCalledTimes(1)
    service.clearAddon('lower')
    service.registerAddonConverter('last', { ...fence('last'), createSession })
    expect(await pool.convert(codeRequest)).toEqual({ ok: false, reason: t('host.addonExportConverterFailed') })
    expect(createSession).toHaveBeenCalledTimes(2)
    await pool.dispose()
  })

  it('转换超时只取消本次请求，后续请求仍可使用已建立的会话', async () => {
    vi.useFakeTimers()
    const service = new AddonExportConverterService()
    const onAddonFault = vi.fn()
    const convert = vi.fn<AddonExportConverterSession['convert']>()
      .mockImplementationOnce(() => new Promise(() => {}))
      .mockResolvedValue(success('retry'))
    const createSession = vi.fn(() => ({ convert, dispose() {} }))
    service.registerAddonConverter('addon', { ...fence('addon'), createSession })
    const pool = service.createExecutionPool({ signal: new AbortController().signal, timeoutMs: 25, onAddonFault })
    try {
      const pending = pool.convert(codeRequest)
      await vi.advanceTimersByTimeAsync(25)
      expect(await pending).toEqual({ ok: false, reason: t('host.addonExportConverterTimeout') })
      expect(convert.mock.calls[0]?.[1].aborted).toBe(true)
      expect(onAddonFault).not.toHaveBeenCalled()
      expect(await pool.convert(codeRequest)).toMatchObject(success('retry'))
      expect(createSession).toHaveBeenCalledTimes(1)
    } finally {
      await pool.dispose()
    }
  })

  it('创建会话也受同一时限，晚到的会话直接释放，不启动转换', async () => {
    vi.useFakeTimers()
    const service = new AddonExportConverterService()
    let finish!: (session: AddonExportConverterSession) => void
    const createSession = vi.fn((_signal: AbortSignal) =>
      new Promise<AddonExportConverterSession>((resolve) => { finish = resolve }))
    service.registerAddonConverter('addon', { ...fence('addon'), createSession })
    const pool = service.createExecutionPool({ signal: new AbortController().signal, timeoutMs: 25 })
    const pending = pool.convert(codeRequest)
    await vi.advanceTimersByTimeAsync(25)
    expect(await pending).toEqual({ ok: false, reason: t('host.addonExportConverterTimeout') })
    expect(createSession.mock.calls[0]?.[0].aborted).toBe(true)
    await pool.dispose()
    const session = { convert: vi.fn(), dispose: vi.fn() }
    finish(session)
    await vi.advanceTimersByTimeAsync(0)
    expect(session.convert).not.toHaveBeenCalled()
    expect(session.dispose).toHaveBeenCalledTimes(1)
  })

  it('停止整个导出时取消正在执行的转换，也取消会话生命周期', async () => {
    const service = new AddonExportConverterService()
    const controller = new AbortController()
    const dispose = vi.fn()
    const started = vi.fn()
    const onAddonFault = vi.fn()
    let notifyStart!: () => void
    const start = new Promise<void>((resolve) => { notifyStart = resolve })
    const createSession = vi.fn((_signal: AbortSignal) => ({
      convert: (_request: AddonExportConvertRequest, signal: AbortSignal) => {
        started(signal)
        notifyStart()
        return new Promise<never>(() => {})
      },
      dispose,
    }))
    const builtin = vi.fn(fence('builtin').createSession)
    service.registerBuiltinConverter({ ...fence('builtin'), createSession: builtin })
    service.registerAddonConverter('addon', { ...fence('addon'), createSession })
    const pool = service.createExecutionPool({ signal: controller.signal, onAddonFault })
    const pending = pool.convert(codeRequest)
    await start
    controller.abort()
    expect(await pending).toEqual({ ok: false, reason: t('host.addonExportConverterCancelled') })
    expect(await pool.convert(codeRequest)).toEqual(await pending)
    expect(started.mock.calls[0]?.[0].aborted).toBe(true)
    expect(createSession.mock.calls[0]?.[0].aborted).toBe(true)
    expect(builtin).not.toHaveBeenCalled()
    await pool.dispose()
    expect(dispose).toHaveBeenCalledTimes(1)
    expect(onAddonFault).not.toHaveBeenCalled()
  })

  it('注销立即中止在途转换，旧代次迟到的异常不暂停新注册', async () => {
    const service = new AddonExportConverterService()
    const onAddonFault = vi.fn()
    const dispose = vi.fn()
    let fail!: (error: Error) => void
    let start!: (signal: AbortSignal) => void
    const started = new Promise<AbortSignal>((resolve) => { start = resolve })
    service.registerAddonConverter('addon', {
      ...fence('old'),
      createSession: () => ({
        convert: (_request, signal) => new Promise((_resolve, reject) => { fail = reject; start(signal) }),
        dispose,
      }),
    })
    const pool = service.createExecutionPool({ signal: new AbortController().signal, onAddonFault })
    try {
      const pending = pool.convert(codeRequest)
      const signal = await started
      service.clearAddon('addon')
      expect(signal.aborted).toBe(true)
      service.registerAddonConverter('addon', fence('new'))
      fail(new Error('late'))
      expect(await pending).toMatchObject(success('new'))
      expect(await pool.convert(codeRequest)).toMatchObject(success('new'))
      expect(onAddonFault).not.toHaveBeenCalled()
      expect(dispose).toHaveBeenCalledTimes(1)
    } finally {
      await pool.dispose()
    }
  })

  it('dispose 等待已建会话释放，单个清理抛错不阻断其他会话', async () => {
    const service = new AddonExportConverterService()
    const error = new Error('cleanup')
    const throwing = vi.fn(async () => { throw error })
    const onAddonFault = vi.fn()
    let complete!: () => void
    const waiting = vi.fn(() => new Promise<void>((resolve) => { complete = resolve }))
    service.registerAddonConverter('throwing', { ...fence('throwing'), createSession: () => ({ convert: async () => success('throwing'), dispose: throwing }) })
    service.registerAddonConverter('addon', {
      ...embed('drawing', () => true),
      createSession: () => ({ convert: async () => success('drawing'), dispose: waiting }),
    })
    const pool = service.createExecutionPool({ signal: new AbortController().signal, onAddonFault })
    await pool.convert(codeRequest)
    await pool.convert(embedRequest)
    const cleanup = pool.dispose()
    expect(throwing).toHaveBeenCalledTimes(1)
    expect(waiting).toHaveBeenCalledTimes(1)
    complete()
    await expect(cleanup).resolves.toBeUndefined()
    expect(onAddonFault).toHaveBeenCalledExactlyOnceWith('throwing', 'dispose', error)
    await pool.dispose()
    expect(waiting).toHaveBeenCalledTimes(1)
  })

  it('在 dispose 截止时间结束等待，归因挂起的组件且并行清理其他会话', async () => {
    vi.useFakeTimers()
    const onAddonFault = vi.fn()
    const service = new AddonExportConverterService(onAddonFault)
    const hanging = vi.fn(() => new Promise<void>(() => {}))
    const other = vi.fn(async () => {})
    service.registerAddonConverter('hanging', {
      ...fence('hanging'), createSession: () => ({ convert: async () => success('hanging'), dispose: hanging }),
    })
    service.registerAddonConverter('other', {
      ...embed('other', () => true), createSession: () => ({ convert: async () => success('other'), dispose: other }),
    })
    const pool = service.createExecutionPool({ signal: new AbortController().signal, disposeTimeoutMs: 20 })
    await pool.convert(codeRequest)
    await pool.convert(embedRequest)
    const closed = vi.fn()
    const cleanup = pool.dispose().then(closed)
    await vi.advanceTimersByTimeAsync(19)
    expect(hanging).toHaveBeenCalledTimes(1)
    expect(other).toHaveBeenCalledTimes(1)
    expect(closed).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    // 先断言完成而不直接等待潜在的挂起 promise，确保红灯可快速失败。
    expect(closed).toHaveBeenCalledTimes(1)
    await cleanup
    expect(onAddonFault).toHaveBeenCalledExactlyOnceWith('hanging', 'dispose', expect.any(Error))
    expect(vi.getTimerCount()).toBe(0)
  })
})
