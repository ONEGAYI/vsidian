// T04（#624）批量导出执行器单元测试：逐文件两段式循环（renderPage →
// awaiting-resources → finalizePrint）、单项失败继续其余、skip 条目跳过、
// 取消保留已完成、resume/resume-all 缺资源选择与配对释放。
// 浏览器链路经 BrowserExportSession 端口替身注入（T01/T02 单测同模式）。
import { describe, expect, it, vi } from 'vitest'
import { dirname, normalize, resolve } from 'node:path'
import { AddonExportConverterService } from '../../src/host/addons/addonExportConverters'
import { prepareExportBatch, type ExportPreflightServices } from '../../src/host/exportPreflight'
import { PermissionService } from '../../src/host/permissionService'
import { RendererReferences } from '../../src/host/rendererReferences'
import { PdfExportBrowserError, PdfExportTargetExistsError, type BrowserExportSession } from '../../src/host/pdfExport/pdfExportJob'
import { PdfBatchJob, type PdfBatchJobPorts } from '../../src/host/pdfExport/pdfExportBatchJob'
import { PdfExportGraphics } from '../../src/host/pdfExport/pdfExportGraphics'
import { PdfPreviewJob } from '../../src/host/pdfExport/pdfExportPreviewJob'
import { planBatchMapping, type PdfBatchConflictStrategy, type PdfBatchItem } from '../../src/shared/pdfExportBatch'
import { PDF_EXPORT_OPTIONS_DEFAULTS } from '../../src/shared/pdfExportOptions'
import type { PdfExportInputPayload } from '../../src/host/pdfExport/pdfExportJob'

const payloadOf = (name: string): PdfExportInputPayload => ({
  docs: [{ fsPath: `D:/v/${name}`, docName: name, text: `# ${name}`, version: 1 }],
  embeds: [],
  mediaEmbeds: [],
  embedFailures: [],
  style: { dark: false, vars: {}, reading: {} },
  snippets: [],
  breaks: false,
})

interface FileScript {
  name: string
  /** captureDoc 失败原因（缺省成功） */
  captureFail?: string
  /** renderPage 失败清单（缺资源分支） */
  failures?: Array<{ kind: string; item: string; reason: string }>
  /** renderPage 抛错分态 */
  renderError?: { code: 'launch' | 'navigate' | 'not-ready' | 'print'; message: string }
  /** writeFile 抛错 */
  writeFail?: boolean
  /** 首次落位撞上已存在目标（无覆盖提交的碰撞重试路径） */
  collisionOnce?: boolean
  /** renderPage 挂起直至 cancel */
  hangingRender?: boolean
}

interface Harness {
  ports: PdfBatchJobPorts
  job: PdfBatchJob
  calls: {
    capture: string[]
    sessionCreate: number
    render: PdfExportInputPayload[]
    writeFile: Array<{ target: string; bytes: number; overwrite: boolean }>
    sessionDispose: number
    sessionCancel: number
  }
  /** 手动驱动 awaiting-resources 选择 */
  choose(choice: 'resume' | 'resume-all' | false): void
}

function makeHarness(files: FileScript[]): Harness {
  const calls: Harness['calls'] = { capture: [], sessionCreate: 0, render: [], writeFile: [], sessionDispose: 0, sessionCancel: 0 }
  const scripts = new Map(files.map((f) => [f.name, f]))
  const collided = new Set<string>()
  /** 挂起中的 renderPage reject 队列：cancel()（killSync 语义）触发连接断开
   *  reject——在途命令立即失败，忠实于生产 browserLauncher 行为 */
  const hangingRejects = new Set<(error: Error) => void>()
  const ports: PdfBatchJobPorts = {
    resolveBrowser: async () => ({ ok: true, browser: { executablePath: 'C:/edge.exe', source: 'found' }, reason: undefined }) as never,
    createSession: (_executablePath: string): BrowserExportSession => {
      calls.sessionCreate++
      return {
        renderPage: vi.fn(async ({ payload }: { payload: PdfExportInputPayload }) => {
          calls.render.push(payload)
          const script: Partial<FileScript> = scripts.get(payload.docs[0]!.docName) ?? {}
          if (script.hangingRender) {
            await new Promise<never>((_, reject) => {
              const rejecter = (error: Error) => { hangingRejects.delete(rejecter); reject(error) }
              hangingRejects.add(rejecter)
            })
          }
          if (script.renderError) {
            throw new PdfExportBrowserError(script.renderError.code as 'launch', script.renderError.message)
          }
          return { ready: true, readyState: {} as never, failures: (script.failures ?? []) as never, headings: [] }
        }),
        finalizePrint: vi.fn(async () => ({ bytes: Buffer.from('%PDF-1.4 mock-bytes'), bookmarks: { written: false, total: 0, skipped: 0, reason: 'disabled' } as never })),
        cancel: vi.fn(() => {
          calls.sessionCancel++
          const error = new Error('CDP connection closed')
          for (const reject of [...hangingRejects]) reject(error)
        }),
        dispose: vi.fn(() => { calls.sessionDispose++ }),
      }
    },
    captureDoc: async (fsPath: string) => {
      const name = fsPath.split('/').pop()!
      calls.capture.push(name)
      const script = scripts.get(name)
      if (script?.captureFail) {
        return { ok: false as const, reason: script.captureFail }
      }
      return { docName: name, capturedVersion: 1, payload: payloadOf(name) }
    },
    writeFile: async (target: string, bytes: Uint8Array, overwrite: boolean) => {
      // basename（去目录、去 "(n)" 编号）映射回源名查 writeFail 脚本
      const base = target.split('/').pop()!
      const name = base.replace(/ \(\d+\)\.pdf$/i, '.pdf').replace(/\.pdf$/i, '.md')
      const script = scripts.get(name)
      if (script?.writeFail) {
        throw new Error('EACCES')
      }
      if (script?.collisionOnce === true && !collided.has(name) && !overwrite) {
        collided.add(name)
        throw new PdfExportTargetExistsError(target)
      }
      calls.writeFile.push({ target, bytes: bytes.length, overwrite })
    },
    locale: () => 'zh-cn',
  }
  const job = new PdfBatchJob(ports)
  return {
    ports, job, calls,
    choose: (choice) => { job.resolveResourceChoice(choice) },
  }
}

const itemsOf = (names: string[]): PdfBatchItem[] =>
  names.map((name, i) => ({ id: `id${i}`, fsPath: `D:/v/${name}`, rootFsPath: 'D:/v', relPath: name }))

/** 组装 plan（默认 rename 策略；同名单文件场景不冲突） */
const planOf = (names: string[], existing: ReadonlySet<string> = new Set(), strategy: PdfBatchConflictStrategy = 'rename') => {
  const items = itemsOf(names)
  const mapping = new Map(planBatchMapping(items, 'D:/out', strategy, existing).map((e) => [e.id, e]))
  return { items, mapping, options: { ...PDF_EXPORT_OPTIONS_DEFAULTS }, strategy, browserPath: undefined }
}

describe('#808 PDF 整批先固定输入并集中预检，再逐份交付', () => {
  const plan = planOf(['a.md', 'b.md', 'skip.md'], new Set(['d:/out/skip.pdf']), 'skip')
  function configured() {
    const h = makeHarness([])
    const calls: string[] = []
    const permissions = new PermissionService('machine', { read: () => [], write: async () => {} }, () => {})
    const choose = vi.fn<ExportPreflightServices['choose']>(async rows => rows.slice(0, 1))
    const converters = new AddonExportConverterService()
    const services = { choose, permissions, rootOf: dirname, references: new RendererReferences(permissions, async () => undefined) }
    const dispose = vi.fn()
    const handle = converters.registerAddonConverter('fixture', {
      kind: 'code-fence', id: 'chart', title: 'Chart', formats: ['png'], languages: ['chart'],
      preflight(request) {
        calls.push('preflight:' + request.target.source)
        return { reads: ['../shared.csv'] }
      },
      createSession() {
        calls.push('session')
        return {
          async convert({ target, format, theme, location, output }) {
            if (target.kind !== 'code-fence' || !output) throw Error('missing output')
            calls.push([target.source, format, theme, location?.purpose, location?.version, location?.from].join(':'))
            return { ok: true, format, bytes: Buffer.from('chart') }
          },
          dispose,
        }
      },
    })
    h.ports.graphics = { converters, prepare: (fences, options) => prepareExportBatch(services, fences, options) }
    const capture = h.ports.captureDoc
    h.ports.captureDoc = async file => {
      const doc = await capture(file)
      if ('payload' in doc) {
        const name = doc.docName
        calls.push('capture:' + name)
        doc.payload.docs[0] = { docName: name, version: 7, fsPath: resolve('vault', name).replaceAll('\\', '/'),
          text: ['# 😄', '', '~~~Chart', name, '~~~'].join('\n') }
        doc.payload.style.dark = true
      }
      return doc
    }
    return { ...h, events: calls, payloads: h.calls.render, choose, dispose, handle }
  }

  it('跳过项不捕获，同一目标按来源两行确认；拒绝保留源码，产物不跨篇', async () => {
    const h = configured()
    expect((await h.job.run(plan)).phase).toBe('done')
    expect(h.events).toEqual(['capture:a.md', 'capture:b.md', 'preflight:a.md', 'preflight:b.md', 'session', 'a.md:png:dark:pdf:7:6'])
    expect(h.choose).toHaveBeenCalledOnce()
    expect(h.choose.mock.calls[0][0].map(row => row.source)).toEqual(h.payloads.map(p => normalize(p.docs[0].fsPath)))
    expect(h.payloads[0].graphics).toMatchObject([{ from: 6, format: 'png', data: Buffer.from('chart').toString('base64') }])
    expect(h.payloads[1].graphics).toMatchObject([{ from: 6, failure: expect.any(String), item: expect.stringContaining('b.md:3') }])
    expect(h.payloads[1].docs[0].text).toContain('~~~Chart')
    expect(h.dispose).toHaveBeenCalledOnce()
  })

  it('取消选择不创建转换或打印会话，也不写盘', async () => {
    const h = configured()
    h.choose.mockResolvedValueOnce(undefined)
    expect((await h.job.run(plan)).phase).toBe('cancelled')
    expect(h.events).not.toContain('session')
    expect(h.payloads).toEqual([])
    expect(h.calls.writeFile).toEqual([])
  })

  it('被动预览不弹框，只预检严格选区中的完整围栏和真正展开的重复嵌入', async () => {
    const h = configured()
    const payload = payloadOf('main.md')
    const prefix = '~~~chart\noutside\n~~~\n\n![[hidden]]\n\n'
    const body = ['~~~chart', 'selected', '~~~', '', '`![[hidden]]`', '', '![[b]]', '', '![[b]]',
      '', '~~~text', '![[hidden]]', '~~~', '', '~~~chart', 'partial'].join('\n')
    const doc = payload.docs[0]
    doc.fsPath = resolve('vault', 'main.md')
    doc.text = prefix + body + '\n~~~'
    payload.fragments = [{ start: prefix.length, end: prefix.length + body.length, text: body }]
    payload.embeds = ['b', 'hidden'].map(inner => ({ inner, fsPath: resolve('vault', inner + '.md'), docName: inner,
      text: '~~~chart\n' + inner + '\n~~~', version: 9 }))
    const result = await new PdfPreviewJob(h.ports).run({ payload, options: plan.options, browserPath: undefined })
    expect(result.ok).toBe(true)
    expect(h.choose).not.toHaveBeenCalled()
    expect(h.events).toEqual(['preflight:selected', 'preflight:b', 'preflight:b'])
    expect(h.payloads[0].graphics?.map(g => [g.from, g.embed?.inner, g.embed?.occurrence])).toEqual([
      [prefix.length, undefined, undefined], [0, 'b', 0], [0, 'b', 1],
    ])
    expect(h.payloads[0].graphics?.every(g => 'failure' in g)).toBe(true)
    expect(payload).not.toHaveProperty('graphics')
  })

  it('打印中提供者撤下，旧字节不得保存，未开始文件不生成', async () => {
    const h = configured()
    const session = h.ports.createSession
    h.ports.createSession = path => {
      const s = session(path)
      const print = s.finalizePrint
      s.finalizePrint = async options => { h.handle.dispose(); return print(options) }
      return s
    }
    expect((await h.job.run(plan)).phase).toBe('cancelled')
    expect(h.calls.writeFile).toEqual([])
    expect(h.dispose).toHaveBeenCalledOnce()
  })

  it.each([0, 1, 2])('选区略过开围栏行首 %i 个空格：预检按原行首，图片按片段行首装配', async skip => {
    const h = configured()
    const payload = payloadOf('main.md')
    const prefix = '# 😄\n\n'
    const block = '  ```chart\nselected\n```'
    const doc = payload.docs[0]
    doc.fsPath = resolve('vault', doc.docName)
    doc.text = prefix + block + '\n'
    const start = prefix.length + skip
    payload.fragments = [{ start, end: prefix.length + block.length, text: block.slice(skip) }]
    const graphics = new PdfExportGraphics(h.ports.graphics)
    try {
      expect(await graphics.prepare([payload], plan.options)).toBe(true)
      const result = await graphics.render(payload)
      expect(h.events).toEqual(['preflight:selected', 'session', 'selected:png:light:pdf:1:' + prefix.length])
      expect(result.graphics).toMatchObject([{ from: start, format: 'png', item: expect.stringContaining('main.md:3') }])
    } finally { await graphics.dispose() }
  })

  it('截掉开围栏的一个标记或缺少闭合符，不预检貌似完整的片段', async () => {
    const h = configured()
    const payload = payloadOf('main.md')
    const first = '  ~~~~chart\nfirst\n~~~~'
    const second = '  ~~~chart\nsecond\n~~~'
    const doc = payload.docs[0]
    doc.fsPath = resolve('vault', doc.docName)
    doc.text = first + '\n\n' + second
    payload.fragments = [
      { start: 3, end: first.length, text: first.slice(3) },
      { start: first.length + 4, end: doc.text.length - 1, text: second.slice(2, -1) },
    ]
    await new PdfPreviewJob(h.ports).run({ payload, options: plan.options, browserPath: undefined })
    expect(h.events).toEqual([])
    expect(h.payloads[0].graphics).toBeUndefined()
  })

  it('从较大代码示例中选出的伪围栏不是源文中可授权的图形', async () => {
    const h = configured()
    const payload = payloadOf('main.md')
    const text = '~~~chart\nnot a real chart\n~~~'
    const doc = payload.docs[0]
    const prefix = '~~~~text\n'
    doc.fsPath = resolve('vault', doc.docName)
    doc.text = prefix + text + '\n~~~~'
    payload.fragments = [{ start: prefix.length, end: prefix.length + text.length, text }]
    await new PdfPreviewJob(h.ports).run({ payload, options: plan.options, browserPath: undefined })
    expect(h.events).toEqual([])
    expect(h.payloads[0].graphics).toBeUndefined()
  })
})

describe('批量执行：逐文件两段式循环', () => {
  it('无预检组件时，首篇等待资源确认期间的编辑不会混入后续正文和嵌入', async () => {
    const h = makeHarness([{ name: 'a.md', failures: [{ kind: 'image', item: 'x.png', reason: 'not-found' }] }])
    h.ports.graphics = { converters: new AddonExportConverterService(), prepare: vi.fn() }
    let version = 1
    const capture = h.ports.captureDoc
    h.ports.captureDoc = async file => {
      const entry = await capture(file)
      if ('payload' in entry && entry.docName === 'b.md') {
        const embed = { inner: 'note', fsPath: 'D:/v/note.md', docName: 'note.md', text: 'note ' + version, version }
        entry.capturedVersion = version
        entry.payload.docs[0] = { ...entry.payload.docs[0], text: 'draft ' + version + ' ![[note]]', version }
        entry.payload.docs.push(embed)
        entry.payload.embeds.push(embed)
      }
      return entry
    }
    const run = h.job.run(planOf(['a.md', 'b.md']))
    await vi.waitFor(() => { expect(h.job.state.phase).toBe('awaiting-resources') })
    version = 2
    h.choose('resume')
    expect((await run).results.map(r => r.status)).toEqual(['success', 'success'])
    expect(h.calls.capture).toEqual(['a.md', 'b.md'])
    expect(h.calls.render[1]).toMatchObject({
      docs: [{ docName: 'b.md', text: 'draft 1 ![[note]]', version: 1 }, { text: 'note 1', version: 1 }],
      embeds: [{ inner: 'note', text: 'note 1', version: 1 }],
    })
    expect(h.ports.graphics.prepare).not.toHaveBeenCalled()
  })

  it('三文件全部成功：每文件一次会话与写入，终态 done', async () => {
    const h = makeHarness([{ name: 'a.md' }, { name: 'b.md' }, { name: 'c.md' }])
    const state = await h.job.run(planOf(['a.md', 'b.md', 'c.md']))
    expect(state.phase).toBe('done')
    expect(state.results.map((r) => r.status)).toEqual(['success', 'success', 'success'])
    expect(h.calls.capture).toEqual(['a.md', 'b.md', 'c.md'])
    expect(h.calls.writeFile).toHaveLength(3)
    expect(h.calls.sessionDispose).toBe(3)
  })

  it('skip 条目不捕获不执行，结果如实登记 skipped', async () => {
    const h = makeHarness([{ name: 'a.md' }, { name: 'b.md' }])
    // skip 策略 + 磁盘已有 a.pdf → a 条目 skip，b 正常导出
    const state = await h.job.run(planOf(['a.md', 'b.md'], new Set(['d:/out/a.pdf']), 'skip'))
    expect(state.phase).toBe('done')
    expect(state.results[0]).toMatchObject({ status: 'skipped', skipReason: 'exists' })
    expect(state.results[1].status).toBe('success')
    expect(h.calls.capture).toEqual(['b.md'])
  })

  it('单项捕获失败继续其余（capture-failed）', async () => {
    const h = makeHarness([{ name: 'a.md' }, { name: 'bad.md', captureFail: 'not-found' }, { name: 'c.md' }])
    const state = await h.job.run(planOf(['a.md', 'bad.md', 'c.md']))
    expect(state.phase).toBe('done')
    expect(state.results[1]).toMatchObject({ status: 'failed', failReason: 'capture-failed' })
    expect(state.results[0].status).toBe('success')
    expect(state.results[2].status).toBe('success')
    expect(h.calls.capture).toEqual(['a.md', 'bad.md', 'c.md'])
    expect(h.calls.render.map(p => p.docs[0].docName)).toEqual(['a.md', 'c.md'])
  })

  it('单项浏览器链路失败继续其余（分态映射）', async () => {
    const h = makeHarness([
      { name: 'a.md' },
      { name: 'dead.md', renderError: { code: 'navigate', message: '导航失败' } },
      { name: 'c.md' },
    ])
    const state = await h.job.run(planOf(['a.md', 'dead.md', 'c.md']))
    expect(state.results[1]).toMatchObject({ status: 'failed', failReason: 'navigate-failed' })
    expect(state.results.map((r) => r.status)).toEqual(['success', 'failed', 'success'])
    expect(h.calls.sessionDispose).toBeGreaterThanOrEqual(3)
  })

  it('单项写入失败继续其余（write-failed）', async () => {
    const h = makeHarness([{ name: 'a.md' }, { name: 'locked.md', writeFail: true }, { name: 'c.md' }])
    const state = await h.job.run(planOf(['a.md', 'locked.md', 'c.md']))
    expect(state.results[1]).toMatchObject({ status: 'failed', failReason: 'write-failed' })
    expect(state.results[2].status).toBe('success')
  })

  it('落位保护：rename/skip 无覆盖提交，overwrite 才允许覆盖', async () => {
    const rename = makeHarness([{ name: 'a.md' }])
    await rename.job.run(planOf(['a.md']))
    expect(rename.calls.writeFile).toEqual([{ target: 'D:/out/a.pdf', bytes: 19, overwrite: false }])

    const skip = makeHarness([{ name: 'a.md' }])
    await skip.job.run(planOf(['a.md'], new Set(), 'skip'))
    expect(skip.calls.writeFile[0]?.overwrite).toBe(false)

    const overwrite = makeHarness([{ name: 'a.md' }])
    await overwrite.job.run(planOf(['a.md'], new Set(), 'overwrite'))
    expect(overwrite.calls.writeFile[0]?.overwrite).toBe(true)
  })

  it('确认后新增同名文件：无覆盖碰撞改落下一编号，已存在文件保留', async () => {
    const h = makeHarness([{ name: 'a.md', collisionOnce: true }])
    const state = await h.job.run(planOf(['a.md']))
    expect(state.phase).toBe('done')
    // 首次计划 a.pdf 撞上确认后新增的文件 → 从名义路径重新编号取 a (2).pdf
    expect(h.calls.writeFile).toEqual([{ target: 'D:/out/a (2).pdf', bytes: 19, overwrite: false }])
    expect(state.results[0]).toMatchObject({ status: 'success', targetPath: 'D:/out/a (2).pdf' })
  })

  it('skip 策略确认后新增同名文件：按跳过收口，不换名生成新文件', async () => {
    const h = makeHarness([{ name: 'a.md', collisionOnce: true }])
    const state = await h.job.run(planOf(['a.md'], new Set(), 'skip'))
    expect(state.phase).toBe('done')
    expect(h.calls.writeFile).toEqual([])
    expect(state.results[0]).toMatchObject({ status: 'skipped', skipReason: 'exists' })
  })

  it('缺资源暂停等待选择：resume 继续当前文件', async () => {
    const h = makeHarness([
      { name: 'a.md', failures: [{ kind: 'image', item: 'x.png', reason: 'not-found' }] },
      { name: 'b.md' },
    ])
    const runPromise = h.job.run(planOf(['a.md', 'b.md']))
    // 等待 awaiting-resources
    await vi.waitFor(() => { expect(h.job.state.phase).toBe('awaiting-resources') })
    expect(h.job.state.resourceIssues).toHaveLength(1)
    h.choose('resume')
    const state = await runPromise
    expect(state.phase).toBe('done')
    expect(state.results.map((r) => r.status)).toEqual(['success', 'success'])
  })

  it('#808 resume-all：首个选择后，后续文件缺资源自动继续不再暂停，但保留各文件警告', async () => {
    const denied = { kind: 'graphic', item: '/vault/B.md:7 · chart · denied', reason: 'source-preserved' }
    const h = makeHarness([
      { name: 'a.md', failures: [{ kind: 'image', item: 'x.png', reason: 'not-found' }] },
      { name: 'b.md', failures: [denied, { kind: 'image', item: 'y.png', reason: 'not-found' }] },
    ])
    const runPromise = h.job.run(planOf(['a.md', 'b.md']))
    await vi.waitFor(() => { expect(h.job.state.phase).toBe('awaiting-resources') })
    h.choose('resume-all')
    const state = await runPromise
    expect(state.phase).toBe('done')
    expect(state.results.map((r) => r.status)).toEqual(['success', 'success'])
    expect(state.results.map(r => r.resourceIssues)).toEqual([
      [{ kind: 'image', item: 'x.png', reason: 'not-found' }],
      [denied, { kind: 'image', item: 'y.png', reason: 'not-found' }],
    ])
  })

  it('准备期间取消：在途捕获返回后不再捕获后续项，全批不开会话、不渲染、不写盘', async () => {
    const h = makeHarness([])
    const capture = h.ports.captureDoc
    h.ports.captureDoc = async file => {
      const entry = await capture(file)
      if (file.endsWith('/b.md')) h.job.cancel()
      return entry
    }
    const state = await h.job.run(planOf(['a.md', 'b.md', 'c.md']))
    expect(state.phase).toBe('cancelled')
    expect(h.calls.capture).toEqual(['a.md', 'b.md'])
    expect(h.calls.sessionCreate).toBe(0)
    expect(h.calls.render).toEqual([])
    expect(h.calls.writeFile).toEqual([])
    expect(state.results).toEqual([])
  })

  it('缺资源时用户取消：当前项 cancelled、剩余不执行、已完成保留（会话优雅释放）', async () => {
    const h = makeHarness([
      { name: 'a.md' },
      { name: 'b.md', failures: [{ kind: 'image', item: 'x.png', reason: 'not-found' }] },
      { name: 'c.md' },
    ])
    const runPromise = h.job.run(planOf(['a.md', 'b.md', 'c.md']))
    await vi.waitFor(() => { expect(h.job.state.phase).toBe('awaiting-resources') })
    h.choose(false)
    const state = await runPromise
    expect(state.phase).toBe('cancelled')
    expect(state.results).toHaveLength(2)
    expect(state.results[0].status).toBe('success')
    expect(state.results[1]).toMatchObject({ status: 'cancelled' })
    // c.md 已固定输入，但未进入生成；b 等待选择时没有在途命令，配对释放即可。
    expect(h.calls.capture).toEqual(['a.md', 'b.md', 'c.md'])
    expect(h.calls.sessionCreate).toBe(2)
    expect(h.calls.sessionDispose).toBe(2)
    expect(h.calls.render.map(p => p.docs[0].docName)).toEqual(['a.md', 'b.md'])
    expect(h.calls.writeFile.map(w => w.target)).toEqual(['D:/out/a.pdf'])
  })

  it('生成中取消：session.cancel 调用（在途命令随连接断开 reject）、当前项 cancelled、终态 cancelled', async () => {
    const h = makeHarness([{ name: 'a.md' }, { name: 'hang.md', hangingRender: true }, { name: 'c.md' }])
    const runPromise = h.job.run(planOf(['a.md', 'hang.md', 'c.md']))
    // 必须等到 renderPage 真正挂起，cancel 才能打断在途命令。
    await vi.waitFor(() => { expect(h.calls.render[1]?.docs[0].docName).toBe('hang.md') })
    h.job.cancel()
    const state = await runPromise
    expect(state.phase).toBe('cancelled')
    expect(state.results[0].status).toBe('success')
    expect(state.results[1].status).toBe('cancelled')
    expect(state.results).toHaveLength(2)
    expect(h.calls.sessionCancel).toBe(1)
    expect(h.calls.capture).toEqual(['a.md', 'hang.md', 'c.md'])
    expect(h.calls.sessionCreate).toBe(2)
    expect(h.calls.sessionDispose).toBe(2)
    expect(h.calls.render.map(p => p.docs[0].docName)).toEqual(['a.md', 'hang.md'])
    expect(h.calls.writeFile.map(w => w.target)).toEqual(['D:/out/a.pdf'])
  })

  it('resolveBrowser 失败：整批 failed、零会话零结果', async () => {
    const h = makeHarness([{ name: 'a.md' }])
    h.ports.resolveBrowser = async () => ({ ok: false, reason: 'no-browser' }) as never
    const state = await h.job.run(planOf(['a.md']))
    expect(state.phase).toBe('failed')
    expect(state.failReason).toBe('no-browser')
    expect(state.results).toHaveLength(0)
    expect(h.calls.capture).toHaveLength(0)
  })

  it('运行中重复 run 返回 busy（防重入）', async () => {
    const h = makeHarness([{ name: 'a.md', hangingRender: false }, { name: 'b.md' }])
    void h.job.run(planOf(['a.md', 'b.md']))
    const again = await h.job.run(planOf(['a.md']))
    expect(again.phase).toBe('running')
  })
})
