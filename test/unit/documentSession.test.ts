// 文档会话契约：宿主侧每个 TextDocument 一个 DocumentSession，管理多面板的
// ready 握手、edit.request 的校验与写回（seq 去重、baseVersion 过期重定位或
// 拒绝）、自家编辑确认（edit.ack）与外部变更广播（doc.changed）。
// 权威文档通过 HostDocumentPort 注入（vscode 层实现），此处用假文档驱动。
import { describe, it, expect, vi } from 'vitest'
import type { TextDocument } from 'vscode'
import { Text } from '@codemirror/state'
import { DocumentSession, type HostDocumentPort, type PanelPort, type SessionNotice } from '../../src/host/documentSession'
import { PasteHistoryTracker } from '../../src/host/pasteHistoryTracker'
import { AddonHistoryCoordinator } from '../../src/host/addonHistoryCoordinator'
import { AddonHistoryProbeHub } from '../../src/host/addonHistoryProbe'
import type { RefReadOutcome } from '../../src/host/hoverDocAccess'
import { HOVER_REFRESH_DEFAULTS } from '../../src/shared/hoverRefresh'
import type { HostToWebview, SerChange, WebviewToHost } from '../../src/shared/protocol'
import { isWebviewToHost } from '../../src/shared/protocol'

vi.mock('vscode', () => ({}))

/** #333 类型化读取端口的成功桩（生产 readRefContentTarget 的出站形态：
 *  markdown kind 标记载荷） */
function mdReadOutcome(
  fsPath: string,
  relPath: string,
  text: string,
  version = 1,
  range?: { start: number; end: number },
  selector: { kind: 'full' } | { kind: 'heading'; anchor: string } | { kind: 'block'; anchor: string } = { kind: 'full' },
): RefReadOutcome {
  return {
    ok: true,
    fsPath,
    relPath,
    content: {
      kind: 'markdown',
      version,
      lfText: text,
      range: range ?? { start: 0, end: text.length },
      selector,
    },
  }
}

function applyToText(text: string, changes: SerChange[]): string {
  const sorted = [...changes].sort((a, b) => a.offset - b.offset)
  let out = text
  let shift = 0
  for (const c of sorted) {
    out = out.slice(0, c.offset + shift) + c.text + out.slice(c.offset + shift + c.length)
    shift += c.text.length - c.length
  }
  return out
}

class FakeDoc implements HostDocumentPort {
  content: string
  ver: number
  /** 权威文档行尾（镜像 vscode.EndOfLine：1=LF、2=CRLF；#81 复制归一驱动） */
  eol: 1 | 2 = 1
  applyCalls: SerChange[][] = []
  applyResult = true
  fireChangeOnApply = true
  holdApply = false
  undoCalls = 0
  redoCalls = 0
  private undoStack: { changes: SerChange[]; before: string }[] = []
  private redoStack: { changes: SerChange[]; before: string }[] = []
  private listener: ((changes: SerChange[], version: number) => void) | undefined

  constructor(text: string) {
    this.content = text
    this.ver = 1
  }

  get version(): number {
    return this.ver
  }

  getText(): string {
    return this.content
  }

  onDocChanged(cb: (changes: SerChange[], version: number) => void): void {
    this.listener = cb
  }

  /** 下一笔 applyChanges 挂起（测试钩子：构造在途 pending 窗口）。
   *  挂起的调用永不完成（模拟断连/超长在途），测试结束时 release 复位标记 */
  holdNextApply(): { release: () => void } {
    this.holdApply = true
    return {
      release: () => {
        this.holdApply = false
      },
    }
  }

  async applyChanges(changes: SerChange[]): Promise<boolean> {
    this.applyCalls.push(changes)
    if (this.holdApply) {
      await new Promise<void>(() => undefined) // 测试钩子：在途挂起（由测试放弃）
      return false
    }
    if (!this.applyResult) return false
    this.undoStack.push({ changes, before: this.content })
    this.redoStack = []
    this.content = applyToText(this.content, changes)
    this.ver++
    if (this.fireChangeOnApply) {
      this.listener?.(changes, this.ver)
    }
    return true
  }

  /** 对已 pop 的编辑组计算精确逆（组内变更互不重叠时；基于其 before 文本） */
  private invertFor(entry: { changes: SerChange[]; before: string }): SerChange[] {
    const out: SerChange[] = []
    for (const c of entry.changes) {
      let delta = 0
      for (const other of entry.changes) {
        if (other !== c && other.offset + other.length <= c.offset) {
          delta += other.text.length - other.length
        }
      }
      const at = c.offset + delta
      out.push({
        offset: at,
        length: c.text.length,
        text: entry.before.slice(c.offset, c.offset + c.length),
      })
    }
    return out
  }

  async undo(): Promise<boolean> {
    this.undoCalls++
    const top = this.undoStack.pop()
    if (!top) return false
    this.redoStack.push(top)
    const inverse = this.invertFor(top)
    this.content = top.before
    this.ver++
    this.listener?.(inverse, this.ver)
    return true
  }

  async redo(): Promise<boolean> {
    this.redoCalls++
    const top = this.redoStack.pop()
    if (!top) return false
    this.undoStack.push(top)
    this.content = applyToText(this.content, top.changes)
    this.ver++
    this.listener?.(top.changes, this.ver)
    return true
  }
}

function setup(
  text = '# 标题\n正文内容',
  opts?: {
    onNotice?: (notice: SessionNotice) => void
    onPanelIdle?: (sessionId: string) => void
    onViewState?: (
      sessionId: string,
      state: Extract<WebviewToHost, { kind: 'view.state' }>,
    ) => void
    /** #96 R1：语言供应者（vscode 层注入 hostLocale + LOCALE_MESSAGES） */
    requestLocale?: () => { lang: string; messages: Record<string, string> } | undefined
    /** #201：宿主文件系统语义（生产装配注入；测试缺省 Windows 语义便于
     *  路径写法归一断言） */
    isWindowsHost?: boolean
  },
) {
  const doc = new FakeDoc(text)
  const session = new DocumentSession(doc, {
    docUri: DOC_URI,
    onNotice: opts?.onNotice,
    onPanelIdle: opts?.onPanelIdle,
    onViewState: opts?.onViewState,
    requestLocale: opts?.requestLocale,
    isWindowsHost: opts?.isWindowsHost ?? true,
  })
  doc.onDocChanged((changes, version) => session.handleDocChanged(changes, version))
  const sent = new Map<string, HostToWebview[]>()
  const attach = (): string => {
    const out: HostToWebview[] = []
    const sessionId = session.attachPanel({ send: (m) => out.push(m) })
    sent.set(sessionId, out)
    return sessionId
  }
  const send = async (sessionId: string, msg: WebviewToHost) =>
    session.handleWebviewMessage(msg, sessionId)
  return { doc, session, attach, send, sent }
}

const DOC_URI = 'file:///d%3A/notes/a.md'

async function readyPanel(s: ReturnType<typeof setup>, sessionId: string): Promise<HostToWebview> {
  await s.send(sessionId, { kind: 'ready' })
  const init = s.sent.get(sessionId)!.at(-1)!
  expect(init.kind).toBe('init')
  return init
}

describe('Live 图形挂点随权威文档的 LF 增量移动', () => {
  it('前后同时编辑、换行和长时间输入都保留原围栏；删除时不借用同码邻居', async () => {
    const block = '~~~chart\r\nx\r\n~~~'
    const { session, doc } = setup('A\r\n' + block + '\r\n' + block)
    const length = block.replaceAll('\r\n', '\n').length
    const lost = vi.fn()
    const first = session.trackLfRange(2, 2 + length, lost)
    const second = session.trackLfRange(3 + length, 3 + 2 * length)
    await doc.applyChanges([{ offset: doc.content.length, length: 0, text: '\r\nB' },
      { offset: 1, length: 0, text: '甲\r\n乙' }])
    expect(first.current()).toEqual({ version: 2, from: 5 })
    for (let i = 0; i < 300; i++) await doc.applyChanges([{ offset: 0, length: 0, text: 'a' }])
    expect(first.current()).toEqual({ version: 302, from: 305 })
    expect(lost).not.toHaveBeenCalled()
    await doc.applyChanges([{ offset: doc.content.indexOf(block), length: block.length + 2, text: '' }])
    expect(first.current()).toBeUndefined()
    expect(lost).toHaveBeenCalledOnce()
    expect(second.current()).toEqual({ version: 303, from: 305 })
    second.dispose()
    expect(second.current()).toBeUndefined()
  })

  it('源码被修改后即使撤回也不复活；会话关闭时释放其余挂点', async () => {
    const { session, doc } = setup('A\n~~~chart\nx\n~~~\nB')
    const block = session.trackLfRange(2, doc.content.length - 2)
    await doc.applyChanges([{ offset: doc.content.indexOf('x'), length: 1, text: 'y' }])
    await doc.undo()
    expect(block.current()).toBeUndefined()
    const next = session.trackLfRange(2, doc.content.length - 2)
    session.dispose()
    expect(next.current()).toBeUndefined()
  })
})

describe('面板休眠', () => {
  it('保留会话身份，终结选区请求及版本已变的定位，唤醒时恢复最新全文、语言与同步', async () => {
    const notices: SessionNotice[] = []
    let lang = 'en'
    const s = setup('abc', { onNotice: (notice) => notices.push(notice), requestLocale: () => ({ lang, messages: {} }) })
    const id = s.attach()
    const peer = s.attach()
    await s.send(id, { kind: 'ready' })
    await s.send(peer, { kind: 'ready' })
    expect(s.session.canHibernatePanel('absent')).toBe(false)
    expect(s.session.hibernatePanel('absent')).toBe(false)
    expect(s.session.canHibernatePanel(id)).toBe(true)
    const locate = s.session.locateAndWait(id, 1, new AbortController().signal)
    const selection = s.session.requestSelection(id)
    const out = s.sent.get(id)!
    out.length = 0
    const panels = s.session['panels']
    expect(panels.get(id)!.syncedLfDoc).toBeDefined()
    expect(panels.get(id)!.syncedLfDoc?.toString()).toBe('abc')

    expect(s.session.hibernatePanel(id)).toBe(true)
    expect(s.session.getInfo().panels[0]).toEqual({ sessionId: id, ready: false, readyCount: 1 })
    expect(panels.get(id)!.syncedLfDoc).toBeUndefined()
    await expect(selection).resolves.toBeUndefined()
    expect(notices).toEqual([])
    await s.doc.applyChanges([{ offset: 3, length: 0, text: ' 外部修改' }])
    await s.send(id, { kind: 'sync.request' })
    s.session.postToPanel(id, { kind: 'findOptions.snapshot', options: { matchCase: true, wholeWord: false, regexp: false } })
    expect(out).toEqual([])
    expect(s.sent.get(peer)?.at(-1)?.kind).toBe('doc.changed')

    lang = 'zh-cn'
    await s.send(id, { kind: 'ready' })
    await expect(locate).resolves.toBe(false)
    expect(s.session.getInfo().panels[0]).toEqual({ sessionId: id, ready: true, readyCount: 2 })
    expect(out).toMatchObject([{ kind: 'init', sessionId: id, text: 'abc 外部修改', version: 2 },
      { kind: 'locale.changed', lang: 'zh-cn' }])
    await s.doc.applyChanges([{ offset: 0, length: 0, text: '!' }])
    expect(out.at(-1)).toMatchObject({ kind: 'doc.changed', version: 3 })
  })

  it('同一版本休眠保留待确认定位，只向目标面板在唤醒时补发并完成确认', async () => {
    const s = setup('abc')
    const id = s.attach()
    const peer = s.attach()
    await readyPanel(s, id)
    const locate = s.session.locateAndWait(id, 1, new AbortController().signal)
    const original = s.sent.get(id)!.at(-1)!
    expect(original.kind).toBe('view.locate')
    if (original.kind !== 'view.locate') return
    let outcome: boolean | undefined
    void locate.then((result) => { outcome = result })
    s.session.hibernatePanel(id)
    await Promise.resolve()
    expect(outcome).toBeUndefined()
    await readyPanel(s, peer)
    await s.send(id, { kind: 'ready' })
    expect(s.sent.get(id)!.slice(-2)).toEqual([expect.objectContaining({ kind: 'init' }), original])
    await s.send(id, { kind: 'view.locate.ack', offset: 1, locateId: original.locateId })
    await expect(locate).resolves.toBe(true)
  })

  it('旧页面在途的图片回包不会送到已休眠或已重新就绪的面板', async () => {
    const s = setup('abc')
    const out: HostToWebview[] = []
    const resolutions: Array<(value: { ok: true; src: string }) => void> = []
    const id = s.session.attachPanel({ send: (message) => out.push(message),
      resolveImage: () => new Promise((resolve) => resolutions.push(resolve)) })
    await s.send(id, { kind: 'ready' })
    const request = (src: string, reqId = 1) => s.send(id, { kind: 'image.request', sessionId: id, docUri: DOC_URI, src, reqId })
    const duringSleep = request('a.png')
    const afterWake = request('b.png')

    s.session.hibernatePanel(id)
    resolutions[0]!({ ok: true, src: 'old-a' })
    await duringSleep
    await s.send(id, { kind: 'ready' })
    resolutions[1]!({ ok: true, src: 'old-b' })
    await afterWake
    expect(out).not.toContainEqual(expect.objectContaining({ kind: 'image.result' }))

    const fresh = request('c.png')
    resolutions[2]!({ ok: true, src: 'new-c' })
    await fresh
    expect(out.at(-1)).toMatchObject({ kind: 'image.result', reqId: 1, src: 'new-c' })
  })

  it('排队及写回在途时禁止休眠，确认后只通知一次，回调抛错不打断确认', async () => {
    const idles: string[] = []
    const s = setup('abc', { onPanelIdle: (id) => { idles.push(id); throw new Error('observer') } })
    const id = s.attach()
    const peer = s.attach()
    await readyPanel(s, id)
    await readyPanel(s, peer)
    const apply = s.doc.applyChanges.bind(s.doc)
    let release!: () => void
    const gate = new Promise<void>((resolve) => { release = resolve })
    s.doc.applyChanges = async (changes) => { await gate; return apply(changes) }
    const edit = s.send(id, { kind: 'edit.request', sessionId: id, docUri: DOC_URI,
      seq: 1, baseVersion: 1, changes: [{ offset: 3, length: 0, text: 'd' }] })
    expect(s.session.canHibernatePanel(id)).toBe(false) // 已入队，apply 尚未开始
    await Promise.resolve()
    expect(s.session.canHibernatePanel(id)).toBe(false) // apply 在途
    expect(s.session.canHibernatePanel(peer)).toBe(true)
    expect(idles).toEqual([])
    release()
    await edit
    expect(s.session.canHibernatePanel(id)).toBe(true)
    expect(idles).toEqual([id])
    expect(s.sent.get(id)?.at(-1)).toMatchObject({ kind: 'edit.ack', ok: true })
    expect(s.sent.get(peer)?.at(-1)).toMatchObject({ kind: 'doc.changed', version: 2 })
  })

  it('R7-S1：旧页的排队编辑经兜底确认后只广播一次，不向新页重放 ACK', async () => {
    const onPanelIdle = vi.fn()
    const s = setup('abcd', { onPanelIdle })
    const id = s.attach()
    await readyPanel(s, id)
    const out = s.sent.get(id)!
    out.length = 0
    s.doc.fireChangeOnApply = false
    const changes = [{ offset: 0, length: 0, text: 'X' }]
    const request = { kind: 'edit.request', sessionId: id, docUri: DOC_URI,
      seq: 1, baseVersion: 1, changes } as const
    const edit = s.send(id, request)
    const duplicate = s.send(id, request)
    const reload = s.send(id, { kind: 'ready' }) // 全局队列尚未开始执行旧请求
    expect(out).toMatchObject([{ kind: 'init', text: 'abcd', version: 1 }])
    expect(s.session.canHibernatePanel(id)).toBe(false)
    await Promise.all([edit, duplicate, reload])

    s.session.handleDocChanged(changes, 2) // 迟到回流不重复广播
    await s.send(id, request) // seq 已结算，不能再写回或将旧回执投给当前页
    expect(s.doc.getText()).toBe('Xabcd')
    expect(out.slice(1)).toEqual([{ kind: 'doc.changed', version: 2, origin: 'external', changes }])
    expect(s.session.canHibernatePanel(id)).toBe(true)
    expect(onPanelIdle.mock.calls).toEqual([[id]])
  })

  it.each(['conflict', 'write-error'] as const)('R8-S1：旧页编辑 %s 独立取回，新页可继续编辑并通知空闲', async (failure) => {
    const onNotice = vi.fn(), onPanelIdle = vi.fn()
    const s = setup('abcd', { onNotice, onPanelIdle })
    const id = s.attach()
    await readyPanel(s, id)
    let failWrite: ((ok: boolean) => void) | undefined
    if (failure === 'write-error') {
      vi.spyOn(s.doc, 'applyChanges').mockReturnValueOnce(new Promise((resolve) => { failWrite = resolve }))
    }
    const edit = s.send(id, { kind: 'edit.request', sessionId: id, docUri: DOC_URI,
      seq: 1, baseVersion: 1, changes: [
        { offset: 0, length: 1, text: 'X' },
        { offset: 2, length: 0, text: '第二段\n继续' },
        { offset: 3, length: 1, text: '' },
      ] })
    if (failWrite) {
      await Promise.resolve() // 已进入 applyChanges，等待宿主裁决
    } else {
      void s.doc.applyChanges([{ offset: 0, length: 1, text: 'Y' }]) // 排队期间同一区间被覆盖
    }
    const out = s.sent.get(id)!
    out.length = 0
    const reload = s.send(id, { kind: 'ready' })
    failWrite?.(false)
    await Promise.all([edit, reload])

    expect(s.session.getConflictState(id)).toMatchObject({ suspended: false, fragments: [] })
    expect(out).toMatchObject([{ kind: 'init', text: failure === 'conflict' ? 'Ybcd' : 'abcd' }])
    expect(s.session.canHibernatePanel(id)).toBe(true)
    expect(onPanelIdle.mock.calls).toEqual([[id]])

    await s.send(id, { kind: 'edit.request', sessionId: id, docUri: DOC_URI,
      seq: 2, baseVersion: s.doc.version, changes: [{ offset: 1, length: 1, text: 'Z' }] })
    expect(s.doc.getText()).toBe(failure === 'conflict' ? 'YZcd' : 'aZcd')
    expect(out.filter((m) => m.kind === 'edit.ack')).toEqual([
      { kind: 'edit.ack', seq: 2, ok: true, version: s.doc.version },
    ])
    expect(onNotice.mock.calls).toEqual([[{
      type: 'retired-edit-failed', reason: failure, sessionId: id, docUri: DOC_URI, fragments: ['X', '第二段\n继续'],
    }]])
  })

  it('R8-S1：旧页排队输入不能混入已存在的冲突现场', async () => {
    const onNotice = vi.fn()
    const s = setup('abcd', { onNotice })
    const id = s.attach()
    await readyPanel(s, id)
    await s.send(id, { kind: 'edit.request', sessionId: id, docUri: DOC_URI,
      seq: 1, baseVersion: 9, changes: [{ offset: 0, length: 1, text: '原冲突' }] })
    const queued = s.send(id, { kind: 'edit.request', sessionId: id, docUri: DOC_URI,
      seq: 2, baseVersion: 1, changes: [{ offset: 2, length: 1, text: 'X' }] })
    await Promise.all([queued, s.send(id, { kind: 'ready' })])

    expect(s.session.getConflictState(id)).toMatchObject({ suspended: true, fragments: ['原冲突'] })
    expect(s.sent.get(id)?.some((m) => m.kind === 'edit.ack' && m.seq === 2)).toBe(false)
    expect(onNotice.mock.calls).toEqual([
      [{ type: 'conflict', sessionId: id, docUri: DOC_URI }],
      [{ type: 'retired-edit-failed', reason: 'conflict', sessionId: id, docUri: DOC_URI, fragments: ['X'] }],
    ])
  })

  it('R9-S1：旧页在途写回失败与空白格候选分别取回，新页 ACK 后可以休眠', async () => {
    const source = 'a|b|c\n---|---|---\n | | \n'
    const failedInput = '旧页写回\n\n'
    const compositionBase = failedInput + source
    const offset = compositionBase.indexOf(' | | ') + 5
    const onNotice = vi.fn(), onPanelIdle = vi.fn()
    const s = setup(source, { onNotice, onPanelIdle })
    const id = s.attach()
    await readyPanel(s, id)
    const out = s.sent.get(id)!
    let finishWrite!: (ok: boolean) => void
    const apply = vi.spyOn(s.doc, 'applyChanges')
      .mockReturnValueOnce(new Promise<boolean>((resolve) => { finishWrite = resolve }))
    const oldEdit = s.send(id, { kind: 'edit.request', sessionId: id, docUri: DOC_URI,
      seq: 1, baseVersion: 1, changes: [{ offset: 0, length: 0, text: failedInput }] })
    try {
      await Promise.resolve()
      expect(apply).toHaveBeenCalledTimes(1)
      await s.send(id, { kind: 'conflict.report', sessionId: id, docUri: DOC_URI,
        version: 1, revision: 1, text: compositionBase, compositionPending: true })
      await s.send(id, { kind: 'composition.changed', sessionId: id, docUri: DOC_URI,
        revision: 2, changes: [{ offset, length: 0, text: '候选' }] })

      out.length = 0
      await s.send(id, { kind: 'ready' })
      expect(s.session.getInfo().panels[0]?.readyCount).toBe(2)
      expect(out).toMatchObject([{ kind: 'init', text: source, version: 1 }])
      expect(s.session.canHibernatePanel(id)).toBe(false) // A 的真实写回仍在途。
      expect(onPanelIdle).not.toHaveBeenCalled()
    } finally {
      finishWrite(false)
      await oldEdit
    }

    await s.send(id, { kind: 'edit.request', sessionId: id, docUri: DOC_URI,
      seq: 2, baseVersion: 1, changes: [{ offset: 0, length: 0, text: '新页\n\n' }] })
    expect(s.doc.getText()).toBe('新页\n\n' + source)
    expect(out.slice(1)).toEqual([{ kind: 'edit.ack', seq: 2, ok: true, version: 2 }])
    expect.soft(s.session.canHibernatePanel(id)).toBe(true)
    expect.soft(onPanelIdle.mock.calls).toEqual([[id], [id]]) // A 失败和 B 确认各解除一次真实占用。
    expect.soft(s.session.getConflictState(id)).toMatchObject({ suspended: false, fragments: [], webviewText: undefined })
    expect(onNotice.mock.calls).toEqual([
      [{ type: 'retired-composition', sessionId: id, docUri: DOC_URI,
        webviewText: compositionBase.slice(0, offset) + '候选' + compositionBase.slice(offset) }],
      [{ type: 'retired-edit-failed', reason: 'write-error', sessionId: id, docUri: DOC_URI, fragments: [failedInput] }],
    ])
  })

  it('R9-S1：组合基线仍等于权威 LF 全文时，重载解除保护但不误报取回', async () => {
    const onNotice = vi.fn(), onPanelIdle = vi.fn()
    const s = setup('a\r\nb', { onNotice, onPanelIdle })
    const id = s.attach()
    await readyPanel(s, id)
    await s.send(id, { kind: 'conflict.report', sessionId: id, docUri: DOC_URI,
      version: 1, revision: 1, text: 'a\nb', compositionPending: true })
    expect(s.session.canHibernatePanel(id)).toBe(false)

    await s.send(id, { kind: 'ready' })
    expect(s.session.canHibernatePanel(id)).toBe(true)
    expect(onPanelIdle.mock.calls).toEqual([[id]])
    expect(onNotice).not.toHaveBeenCalled()
  })

  it('冲突暂停与组合输入期间不休眠；权威 resync 或组合结束后才通知空闲', async () => {
    const idles: string[] = []
    const s = setup('abc', { onPanelIdle: (id) => idles.push(id) })
    const id = s.attach()
    await readyPanel(s, id)
    await s.send(id, { kind: 'edit.request', sessionId: id, docUri: DOC_URI,
      seq: 1, baseVersion: 9, changes: [{ offset: 0, length: 1, text: '待取回' }] })
    expect(s.session.getConflictState(id)).toMatchObject({ suspended: true, fragments: ['待取回'] })
    expect(s.session.canHibernatePanel(id)).toBe(false)
    expect(idles).toEqual([])
    expect(s.session.resumePanel(id)).toBe(true)
    expect(s.sent.get(id)?.at(-1)).toMatchObject({ kind: 'doc.resync', text: 'abc' })
    expect(s.session.canHibernatePanel(id)).toBe(true)
    expect(idles).toEqual([id])

    await s.send(id, { kind: 'conflict.report', sessionId: id, docUri: DOC_URI,
      version: 1, revision: 1, text: 'abc候选', compositionPending: true })
    expect(s.session.canHibernatePanel(id)).toBe(false)
    await s.send(id, { kind: 'conflict.report', sessionId: id, docUri: DOC_URI,
      version: 1, revision: 2, text: 'abc', compositionPending: false })
    expect(s.session.canHibernatePanel(id)).toBe(true)
    s.session.resumePanel(id) // 已空闲，不重复通知
    expect(idles).toEqual([id, id])
  })
})

describe('R10-S1：组合保护期间的冲突快照', () => {
  const source = '标题\n正文'
  const latest = source + '候选\n后续键入'

  async function setupPendingComposition() {
    const notices: SessionNotice[] = []
    const onPanelIdle = vi.fn()
    const s = setup(source, { onNotice: (notice) => notices.push(notice), onPanelIdle })
    const id = s.attach()
    await readyPanel(s, id)
    const report = { kind: 'conflict.report', sessionId: id, docUri: DOC_URI, version: 1 } as const
    await s.send(id, { ...report, revision: 1, text: source + '候选', compositionPending: true })
    return { s, id, report, notices, onPanelIdle }
  }

  it('普通快照立即可取回，后续组合增量从最新全文叠加，关窗不丢字', async () => {
    const { s, id, report, notices } = await setupPendingComposition()
    await s.send(id, { ...report, revision: 2, text: latest })

    expect.soft(s.session.getConflictState(id)?.webviewText).toBe(latest)
    expect(s.session.canHibernatePanel(id)).toBe(false)

    // 追加坐标已超出旧组合快照，必须基于刚收到的全文应用。
    await s.send(id, { kind: 'composition.changed', sessionId: id, docUri: DOC_URI,
      revision: 3, changes: [{ offset: latest.length, length: 0, text: '再组合' }] })
    const expected = latest + '再组合'
    expect.soft(s.session.getConflictState(id)?.webviewText).toBe(expected)
    s.session.detachPanel(id)
    expect(notices).toEqual([{
      type: 'panel-closed-with-input', sessionId: id, docUri: DOC_URI, fragments: [], webviewText: expected,
    }])
  })

  it('仅 webview 挂起时，重载用最新全文退役候选并解除组合保护', async () => {
    const { s, id, report, notices, onPanelIdle } = await setupPendingComposition()
    await s.send(id, { ...report, revision: 2, text: latest })
    expect(s.session.getConflictState(id)?.suspended).toBe(false)
    expect(s.session.canHibernatePanel(id)).toBe(false)

    await s.send(id, { kind: 'ready' })

    expect(s.session.getConflictState(id)).toMatchObject({ reloaded: true, webviewText: undefined })
    expect(s.session.canHibernatePanel(id)).toBe(true)
    expect(onPanelIdle.mock.calls).toEqual([[id]])
    expect(notices).toEqual([{
      type: 'retired-composition', sessionId: id, docUri: DOC_URI, webviewText: latest,
    }])
  })

  it('显式结束组合后，普通上报只保存全文，不重建组合快照或接受组合增量', async () => {
    const { s, id, report, onPanelIdle } = await setupPendingComposition()
    await s.send(id, { ...report, revision: 2, text: source, compositionPending: false })

    const buildSnapshot = vi.spyOn(Text, 'of')
    try {
      await s.send(id, { ...report, revision: 3, text: latest })
      expect(buildSnapshot).not.toHaveBeenCalled()
    } finally {
      buildSnapshot.mockRestore()
    }
    await s.send(id, { kind: 'composition.changed', sessionId: id, docUri: DOC_URI,
      revision: 4, changes: [{ offset: latest.length, length: 0, text: '迟到候选' }] })

    expect(s.session.getConflictState(id)?.webviewText).toBe(latest)
    expect(s.session.canHibernatePanel(id)).toBe(true)
    expect(onPanelIdle.mock.calls).toEqual([[id]])
  })

  it('同一启动的复制请求使用最新候选，恢复清空输入但不接受迟到的同代报告', async () => {
    const { s, id, report, notices, onPanelIdle } = await setupPendingComposition()
    await s.send(id, { ...report, revision: 3, text: latest })
    const delta = { kind: 'composition.changed', sessionId: id, docUri: DOC_URI,
      changes: [{ offset: latest.length, length: 0, text: '!' }] } as const
    await s.send(id, { ...delta, changes: [...delta.changes], revision: 4 })
    for (const revision of [4, 3]) {
      await s.send(id, { ...report, revision, text: '迟到全文', compositionPending: false })
      await s.send(id, { ...delta, changes: [...delta.changes], revision })
      expect(s.session.getConflictState(id)?.webviewText).toBe(latest + '!')
    }

    await s.send(id, { kind: 'conflict.action', sessionId: id, docUri: DOC_URI, action: 'copy' })
    expect(notices).toEqual([{ type: 'copy-request', sessionId: id, docUri: DOC_URI }])
    expect(s.session.getConflictState(id)).toMatchObject({ reloaded: false, webviewText: latest + '!' })
    expect(s.session.resumePanel(id)).toBe(true)
    expect(s.sent.get(id)?.at(-1)).toMatchObject({ kind: 'doc.resync', text: source })
    await s.send(id, { ...report, revision: 4, text: '恢复前的重发', compositionPending: true })
    expect(s.session.getConflictState(id)).toEqual({ suspended: false, reloaded: false,
      fragments: [], webviewText: undefined, webviewVersion: undefined })
    expect(s.session.canHibernatePanel(id)).toBe(true)
    expect(onPanelIdle.mock.calls).toEqual([[id]])
  })
})

describe('ready 握手与 init', () => {
  it('dirty 状态的空内容事件不广播，也不挤掉内容版本日志', async () => {
    const s = setup('abc')
    const id = s.attach()
    await readyPanel(s, id)
    await s.doc.applyChanges([{ offset: 0, length: 0, text: 'X' }])
    await s.doc.applyChanges([{ offset: 0, length: 0, text: 'Y' }])
    s.sent.get(id)!.length = 0
    for (let i = 0; i < 300; i++) s.session.handleDocChanged([], s.doc.version)
    expect(s.sent.get(id)).toEqual([])
    await s.send(id, {
      kind: 'edit.request', sessionId: id, docUri: DOC_URI,
      seq: 1, baseVersion: 1, changes: [{ offset: 3, length: 0, text: '尾' }],
    })
    expect(s.doc.content).toBe('YXabc尾')
    expect(s.sent.get(id)!.at(-1)).toMatchObject({ kind: 'edit.ack', ok: true })
  })

  it('ready 后发送 init：sessionId、docUri、全文与版本', async () => {
    const s = setup('# 你好\n')
    const id = s.attach()
    const init = await readyPanel(s, id)
    expect(init).toMatchObject({ kind: 'init', sessionId: id, version: 1, text: '# 你好\n' })
    if (init.kind === 'init') {
      expect(init.docUri).toBe(DOC_URI)
    }
  })

  it('init 的 docUri 取自构造时传入的文档 uri', async () => {
    const doc = new FakeDoc('x')
    const session = new DocumentSession(doc, { docUri: 'file:///b.md' })
    const out: HostToWebview[] = []
    const id = session.attachPanel({ send: (m) => out.push(m) })
    await session.handleWebviewMessage({ kind: 'ready' }, id)
    expect(out[0]).toMatchObject({ kind: 'init', docUri: 'file:///b.md' })
  })

  it('#577 注入 docFsPath 时 init 携带宿主权威 fsPath；缺省不下发（旧形态不变）', async () => {
    const withFs = new DocumentSession(new FakeDoc('x'), {
      docUri: 'file:///d%3A/notes/a.md', docFsPath: 'd:\\notes\\a.md',
    })
    const outA: HostToWebview[] = []
    const idA = withFs.attachPanel({ send: (m) => outA.push(m) })
    await withFs.handleWebviewMessage({ kind: 'ready' }, idA)
    expect(outA[0]).toMatchObject({ kind: 'init', fsPath: 'd:\\notes\\a.md' })

    const withoutFs = new DocumentSession(new FakeDoc('x'), { docUri: 'file:///d%3A/notes/b.md' })
    const outB: HostToWebview[] = []
    const idB = withoutFs.attachPanel({ send: (m) => outB.push(m) })
    await withoutFs.handleWebviewMessage({ kind: 'ready' }, idB)
    expect(outB[0]).toMatchObject({ kind: 'init' })
    if (outB[0].kind === 'init') {
      expect('fsPath' in outB[0]).toBe(false)
    }
  })

  it('ready 重复到达（webview 重载）时重发最新 init', async () => {
    const s = setup()
    const id = s.attach()
    await readyPanel(s, id)
    // 模拟外部变更推进文档
    s.doc.content = '新文本'
    s.doc.ver++
    s.session.handleDocChanged([{ offset: 0, length: 4, text: '新文本' }], 2)
    await s.send(id, { kind: 'ready' })
    const init = s.sent.get(id)!.at(-1)!
    expect(init).toMatchObject({ kind: 'init', version: 2, text: '新文本', sessionId: id })
  })

  it('未 ready 的面板不接收 doc.changed 广播（后续 init 自带最新文本）', async () => {
    const s = setup()
    const id = s.attach()
    s.doc.content = '外部改写'
    s.doc.ver++
    s.session.handleDocChanged([{ offset: 0, length: 6, text: '外部改写' }], 2)
    const msgs = s.sent.get(id)!
    expect(msgs).toHaveLength(0)
    const init = await readyPanel(s, id)
    expect(init).toMatchObject({ version: 2, text: '外部改写' })
  })
})

describe('#244 宿主直接父来源与当前路径', () => {
  it('#246 子卡准入跟随面板收到的深度，存储迟到的旧值不能覆盖收缩或恢复', async () => {
    const bPath = 'D:\\notes\\b.md'
    let stored = 3
    const session = new DocumentSession(new FakeDoc('![[B]]'), {
      docUri: DOC_URI, rootFsPath: 'D:\\notes\\a.md', isWindowsHost: true, getEmbedDepthLimit: () => stored,
    })
    const out: HostToWebview[] = []
    const id = session.attachPanel({
      send: (message) => out.push(message),
      requestSettings: () => ({ 'embed.maxDepth': stored }),
      readHoverSource: async () => ({ version: 1, text: '![[C]]' }),
      readHoverTarget: ({ target }, report) => report(target === 'B'
        ? mdReadOutcome(bPath, 'b.md', '![[C]]')
        : mdReadOutcome('D:\\notes\\c.md', 'c.md', '# C')),
    })
    await session.handleWebviewMessage({ kind: 'ready' }, id)
    const request = async (reqId: number, target: 'B' | 'C') => {
      await session.handleWebviewMessage({
        kind: 'hover.request', sessionId: id, docUri: DOC_URI, reqId, instanceId: `mount-${reqId}`,
        occurrenceId: target, sourceStart: 0, sourceEnd: 6, target, retainSource: true,
        ...(target === 'C' ? { source: { parentInstanceId: 'B', sourceDocUri: bPath } } : {}),
      }, id)
      return out.at(-1) as Extract<HostToWebview, { kind: 'hover.result' }>
    }
    const first = await request(1, 'B')
    expect(first.ok && session.retainHoverSource(id, bPath, 'B', first.sourceLeaseId)).toBe(true)
    stored = 1
    await session.handleWebviewMessage({ kind: 'settings.get' }, id)
    expect(out.at(-1)).toMatchObject({ kind: 'settings.snapshot', values: { 'embed.maxDepth': 1 } })
    stored = 3
    expect(await request(2, 'C')).toMatchObject({ ok: false, reason: 'depth' })
    stored = 1

    session.postToPanel(id, { kind: 'settings.changed', values: { 'embed.maxDepth': 3 } })
    // 面板已恢复到 3；模拟另一键的迟到广播让 globalState 暂时仍读到 1。
    expect(await request(3, 'C')).toMatchObject({ ok: true, depth: 2 })
    stored = 3
    session.postToPanel(id, { kind: 'settings.changed', values: { 'embed.maxDepth': 1 } })
    expect(await request(4, 'C')).toMatchObject({ ok: false, reason: 'depth' })

    // 新页面尚未拉取快照时不继承上一个页面的限制。
    await session.handleWebviewMessage({ kind: 'ready' }, id)
    const reloaded = await request(5, 'B')
    expect(reloaded.ok && session.retainHoverSource(id, bPath, 'B', reloaded.sourceLeaseId)).toBe(true)
    expect(await request(6, 'C')).toMatchObject({ ok: true, depth: 2 })
    session.dispose()
  })

  it('只接已送达且仍订阅的 B；版本、范围、原文与回指 A 分别验证', async () => {
    const bPath = 'D:\\notes\\b.md'
    const aPath = 'D:\\notes\\a.md'
    const b = { version: 1, text: '![[C]]\n![[A]]' }
    const doc = new FakeDoc('![[B]]')
    const session = new DocumentSession(doc, { docUri: DOC_URI, rootFsPath: aPath, isWindowsHost: true })
    const out: HostToWebview[] = []
    const reads: Array<{ target: string; source?: string }> = []
    const id = session.attachPanel({
      send: (m) => out.push(m),
      readHoverSource: async (fsPath) => fsPath === bPath ? b : null,
      readHoverTarget: (payload, report) => {
        reads.push({ target: payload.target, source: payload.verifiedSource?.fsPath })
        const fsPath = payload.target === 'B' ? bPath : payload.target === 'A' ? aPath : 'D:\\notes\\c.md'
        const text = payload.target === 'B' ? b.text : '# target'
        report(mdReadOutcome(fsPath, `${payload.target}.md`, text))
      },
    })
    await session.handleWebviewMessage({ kind: 'ready' }, id)
    const request = async (reqId: number, target: string, start: number, end: number) => {
      await session.handleWebviewMessage({ kind: 'hover.request', sessionId: id, docUri: DOC_URI,
        reqId, instanceId: `mount-${reqId}`, occurrenceId: `child-${reqId}`,
        sourceStart: start, sourceEnd: end, target,
        source: { parentInstanceId: 'root-b', sourceDocUri: bPath }, retainSource: true }, id)
      return out.at(-1) as Extract<HostToWebview, { kind: 'hover.result' }>
    }
    await session.handleWebviewMessage({ kind: 'hover.request', sessionId: id, docUri: DOC_URI,
      reqId: 1, instanceId: 'mount-b', occurrenceId: 'root-b', sourceStart: 0, sourceEnd: 6,
      target: 'B', retainSource: true }, id)
    const first = out.at(-1) as Extract<HostToWebview, { kind: 'hover.result'; ok: true }>
    expect(first).toMatchObject({ ok: true, depth: 1 })
    expect(session.retainHoverSource(id, bPath, 'root-b', first.sourceLeaseId)).toBe(true)
    expect(await request(2, 'C', 0, 6)).toMatchObject({ ok: true, depth: 2 })
    expect(reads.at(-1)).toEqual({ target: 'C', source: bPath })
    expect(await request(3, 'A', 7, 13)).toMatchObject({ ok: false, reason: 'cycle' })
    expect(await request(4, 'Wrong', 0, 6)).toMatchObject({ ok: false, reason: 'source-expired' })
    expect(await request(5, 'C', 7, 13)).toMatchObject({ ok: false, reason: 'source-expired' })
    b.version = 2
    expect(await request(6, 'C', 0, 6)).toMatchObject({ ok: false, reason: 'source-expired' })
    await session.handleWebviewMessage({ kind: 'hover.unwatch', sessionId: id, docUri: DOC_URI,
      fsPath: bPath, instanceId: 'root-b' }, id)
    expect(await request(7, 'C', 0, 6)).toMatchObject({ ok: false, reason: 'source-expired' })
  })

  it('两个目录的同名 C 按各自 B 来源读，缓存形态不跨来源命中', async () => {
    const doc = new FakeDoc('![[one/B]]\n![[two/B]]')
    const session = new DocumentSession(doc, { docUri: DOC_URI, rootFsPath: 'D:\\notes\\a.md', isWindowsHost: true })
    const out: HostToWebview[] = []
    const served: string[] = []
    const bText = '![[C]]'
    const id = session.attachPanel({
      send: (m) => out.push(m),
      readHoverSource: async () => ({ version: 1, text: bText }),
      readHoverTarget: (payload, report) => {
        const source = payload.verifiedSource?.fsPath ?? ''
        served.push(`${source}:${payload.target}`)
        const fsPath = payload.target === 'C' ? source.replace('B.md', 'C.md')
          : `D:\\notes\\${payload.target.replaceAll('/', '\\')}.md`
        const text = payload.target === 'C' ? '# C' : bText
        report(mdReadOutcome(fsPath, `${payload.target}.md`, text))
      },
    })
    await session.handleWebviewMessage({ kind: 'ready' }, id)
    for (const [index, parent] of ['one/B', 'two/B'].entries()) {
      await session.handleWebviewMessage({ kind: 'hover.request', sessionId: id, docUri: DOC_URI,
        reqId: index + 1, instanceId: `mount-${index}`, occurrenceId: `parent-${index}`,
        sourceStart: 0, sourceEnd: 10, target: parent, retainSource: true }, id)
      const result = out.at(-1) as Extract<HostToWebview, { kind: 'hover.result'; ok: true }>
      expect(session.retainHoverSource(id, result.target.fsPath, `parent-${index}`, result.sourceLeaseId)).toBe(true)
    }
    for (const index of [0, 1, 0]) {
      const sourceDocUri = `D:\\notes\\${index === 0 ? 'one' : 'two'}\\B.md`
      await session.handleWebviewMessage({ kind: 'hover.request', sessionId: id, docUri: DOC_URI,
        reqId: index + 10, instanceId: `child-${index}`, occurrenceId: `occ-${index}`,
        sourceStart: 0, sourceEnd: 6, target: 'C',
        source: { parentInstanceId: `parent-${index}`, sourceDocUri } }, id)
      expect(out.at(-1)).toMatchObject({ ok: true, target: { fsPath: sourceDocUri.replace('B.md', 'C.md') } })
    }
    expect(served.filter((x) => x.endsWith(':C'))).toEqual([
      'D:\\notes\\one\\B.md:C', 'D:\\notes\\two\\B.md:C',
    ])
  })

  it('B 同 fsPath 未保存版本前移后旧子拒绝；新租约更新父关系且新子可读', async () => {
    const bPath = 'D:\\notes\\b.md'
    const b = { version: 1, text: '![[Old]]' }
    const session = new DocumentSession(new FakeDoc('![[B]]'),
      { docUri: DOC_URI, rootFsPath: 'D:\\notes\\a.md', isWindowsHost: true })
    const out: HostToWebview[] = []
    const id = session.attachPanel({
      send: (m) => out.push(m),
      readHoverSource: async () => b,
      readHoverTarget: (payload, report) => {
        const text = payload.target === 'B' ? b.text : '# leaf'
        report(mdReadOutcome(
          payload.target === 'B' ? bPath : `D:\\notes\\${payload.target}.md`,
          `${payload.target}.md`, text, payload.target === 'B' ? b.version : 1))
      },
    })
    await session.handleWebviewMessage({ kind: 'ready' }, id)
    const loadB = async (reqId: number): Promise<string> => {
      await session.handleWebviewMessage({ kind: 'hover.request', sessionId: id, docUri: DOC_URI,
        reqId, instanceId: `mount-b-${reqId}`, occurrenceId: 'root-b',
        sourceStart: 0, sourceEnd: 6, target: 'B', retainSource: true }, id)
      const result = out.at(-1) as Extract<HostToWebview, { kind: 'hover.result'; ok: true }>
      expect(result.ok).toBe(true)
      return result.sourceLeaseId!
    }
    const child = async (reqId: number, target: string) => {
      await session.handleWebviewMessage({ kind: 'hover.request', sessionId: id, docUri: DOC_URI,
        reqId, instanceId: `child-${reqId}`, occurrenceId: `child-occ-${reqId}`,
        sourceStart: 0, sourceEnd: b.text.length, target,
        source: { parentInstanceId: 'root-b', sourceDocUri: bPath } }, id)
      return out.at(-1)
    }
    expect(session.retainHoverSource(id, bPath, 'root-b', await loadB(1))).toBe(true)
    expect(await child(2, 'Old')).toMatchObject({ ok: true })
    b.version = 2
    b.text = '![[New]]'
    session.invalidateHoverReads(bPath)
    expect(await child(3, 'New')).toMatchObject({ ok: false, reason: 'source-expired' })
    expect(session.retainHoverSource(id, bPath, 'root-b', await loadB(4))).toBe(true)
    expect(await child(5, 'Old')).toMatchObject({ ok: false, reason: 'source-expired' })
    expect(await child(6, 'New')).toMatchObject({ ok: true, depth: 2 })
  })

  it('同 occurrence 多笔在途读取按请求实数限 8，旧回报不能结算其他请求', async () => {
    const session = new DocumentSession(new FakeDoc('![[B]]'),
      { docUri: DOC_URI, rootFsPath: 'D:\\notes\\a.md', isWindowsHost: true })
    const out: HostToWebview[] = []
    const complete: Array<() => void> = []
    const id = session.attachPanel({
      send: (m) => out.push(m),
      readHoverTarget: (_payload, report) => {
        complete.push(() => report(mdReadOutcome('D:\\notes\\b.md', 'b.md', '# B')))
      },
    })
    await session.handleWebviewMessage({ kind: 'ready' }, id)
    const request = async (n: number) => session.handleWebviewMessage({ kind: 'hover.request',
      sessionId: id, docUri: DOC_URI, reqId: n, instanceId: `request-${n}`,
      occurrenceId: 'same-occurrence', sourceStart: 0, sourceEnd: 6,
      target: `target-${n}`, retainSource: true }, id)
    for (let i = 1; i <= 12; i++) await request(i)
    expect(complete).toHaveLength(8)
    expect(out.filter((m) => m.kind === 'hover.result' && !m.ok && m.reason === 'budget')).toHaveLength(4)
    complete[0]!()
    await new Promise((resolve) => setTimeout(resolve, 0))
    await request(13)
    expect(complete).toHaveLength(9)
    complete[0]!() // 同一个回报重复送达，不得再结算第 13 笔的槽。
    await request(14)
    expect(complete).toHaveLength(9)
    expect(out.at(-1)).toMatchObject({ kind: 'hover.result', ok: false, reason: 'budget' })
  })

  it('失效刷新后 unwatch 仍按真实端口在途数限 8，直到回报才还槽', async () => {
    const session = new DocumentSession(new FakeDoc('![[B]]'),
      { docUri: DOC_URI, rootFsPath: 'D:\\notes\\a.md', isWindowsHost: true })
    const out: HostToWebview[] = []
    const held: Array<() => void> = []
    const first = new Set<string>()
    const id = session.attachPanel({
      send: (m) => out.push(m),
      readHoverTarget: (payload, report) => {
        const fsPath = `D:\\notes\\${payload.target}.md`
        const done = () => report(mdReadOutcome(fsPath, `${payload.target}.md`, '# B'))
        if (!first.has(payload.target)) {
          first.add(payload.target)
          done()
        } else held.push(done)
      },
    })
    await session.handleWebviewMessage({ kind: 'ready' }, id)
    const request = (n: number, refresh: boolean) => session.handleWebviewMessage({ kind: 'hover.request',
      sessionId: id, docUri: DOC_URI, reqId: refresh ? n + 100 : n,
      instanceId: `request-${n}`, occurrenceId: `root-${n}`,
      sourceStart: 0, sourceEnd: 6, target: `B${n}`, retainSource: true }, id)
    for (let i = 0; i < 10; i++) {
      await request(i, false)
      const result = out.at(-1) as Extract<HostToWebview, { kind: 'hover.result'; ok: true }>
      const fsPath = `D:\\notes\\B${i}.md`
      await session.handleWebviewMessage({ kind: 'hover.watch', sessionId: id, docUri: DOC_URI,
        fsPath, instanceId: `root-${i}`, sourceLeaseId: result.sourceLeaseId }, id)
      session.invalidateHoverReads(fsPath)
      await request(i, true)
      await session.handleWebviewMessage({ kind: 'hover.unwatch', sessionId: id, docUri: DOC_URI,
        fsPath, instanceId: `root-${i}` }, id)
    }
    expect(held).toHaveLength(8)
    expect(out.filter((m) => m.kind === 'hover.result' && !m.ok && m.reason === 'budget')).toHaveLength(2)
    held[0]!()
    await new Promise((resolve) => setTimeout(resolve, 0))
    await request(10, false)
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(out.at(-1)).toMatchObject({ kind: 'hover.result', ok: true })
  })

  it('同 occurrence 旧回包 lease 释放不撤销仍在途的新读取预算', async () => {
    const session = new DocumentSession(new FakeDoc('![[B]]'),
      { docUri: DOC_URI, rootFsPath: 'D:\\notes\\a.md', isWindowsHost: true })
    const out: HostToWebview[] = []
    const complete: Array<() => void> = []
    const id = session.attachPanel({
      send: (m) => out.push(m),
      readHoverTarget: (payload, report) => {
        complete.push(() => report(mdReadOutcome(
          `D:\\notes\\${payload.target}.md`, `${payload.target}.md`, '# target')))
      },
    })
    await session.handleWebviewMessage({ kind: 'ready' }, id)
    for (const reqId of [1, 2]) await session.handleWebviewMessage({ kind: 'hover.request',
      sessionId: id, docUri: DOC_URI, reqId, instanceId: `request-${reqId}`,
      occurrenceId: 'same', sourceStart: 0, sourceEnd: 6,
      target: `B${reqId}`, retainSource: true }, id)
    complete[0]!()
    await new Promise((resolve) => setTimeout(resolve, 0))
    const old = out.find((m) => m.kind === 'hover.result' && m.reqId === 1)
    expect(old).toMatchObject({ ok: true })
    if (!old || old.kind !== 'hover.result' || !old.ok || !old.sourceLeaseId) throw new Error('missing old lease')
    await session.handleWebviewMessage({ kind: 'hover.source.release', sessionId: id,
      docUri: DOC_URI, sourceLeaseId: old.sourceLeaseId }, id)
    complete[1]!()
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(out.find((m) => m.kind === 'hover.result' && m.reqId === 2)).toMatchObject({ ok: true })
  })

  it('#342 web 成功出站就地释放 occurrence 预留（重复外链悬停不耗尽面板实例预算）', async () => {
    // review 修复：web 成功分支出站后提前 return，曾跳过租约/attachContent/
    // unwatch 等全部释放路径——每次外链悬停滞留一个面板实例预留，64 次
    // 开-关后新悬停一律 budget 拒绝。出站即 release 后，独立 occurrence
    // 反复悬停不占用面板实例预算
    const session = new DocumentSession(new FakeDoc('![[B]]'),
      { docUri: DOC_URI, rootFsPath: 'D:\\notes\\a.md', isWindowsHost: true })
    const out: HostToWebview[] = []
    const id = session.attachPanel({
      send: (m) => out.push(m),
      readHoverTarget: (_payload, report) => {
        report({
          ok: true,
          fsPath: '',
          relPath: '',
          content: {
            kind: 'web',
            url: 'https://example.com/a',
            domain: 'example.com',
            title: 'A',
            description: 'd',
            iconSrc: 'data:image/svg+xml;base64,PHN2Zy8+',
            coverSrc: 'data:image/png;base64,AAAA',
          },
        })
      },
    })
    await session.handleWebviewMessage({ kind: 'ready' }, id)
    // 面板实例上限 64：80 次独立 occurrence 全部成功 = 无预留滞留
    //（修复前第 65 次起 budget 拒绝）
    for (let i = 1; i <= 80; i++) {
      await session.handleWebviewMessage({ kind: 'hover.request', sessionId: id, docUri: DOC_URI,
        reqId: i, instanceId: `hover-${i}`, occurrenceId: `web-occ-${i}`,
        sourceStart: 0, sourceEnd: 6, target: 'https://example.com/a' }, id)
      expect(out.at(-1), `第 ${i} 次外链悬停不应被预算拒绝`)
        .toMatchObject({ kind: 'hover.result', ok: true, contentKind: 'web',
          web: { iconSrc: 'data:image/svg+xml;base64,PHN2Zy8+', coverSrc: 'data:image/png;base64,AAAA' } })
    }
  })
})

describe('ready 即语言校准（#96 R1：每次 ready 幂等补发 locale.changed）', () => {
  it('首次 ready：init 之后补发 locale.changed（携供应者当前生效语言）', async () => {
    const s = setup('# a\n', {
      requestLocale: () => ({ lang: 'zh-cn', messages: { 'k.a': '词' } }),
    })
    const id = s.attach()
    await s.send(id, { kind: 'ready' })
    const msgs = s.sent.get(id)!
    expect(msgs[0]?.kind).toBe('init')
    expect(msgs[1]).toEqual({
      kind: 'locale.changed',
      lang: 'zh-cn',
      messages: { 'k.a': '词' },
    })
  })

  it('重复 ready（webview 重载）同样补发：数据岛装回创建时旧语言被拉正', async () => {
    let lang = 'en'
    const s = setup('x', {
      requestLocale: () => ({ lang, messages: { 'k.a': 'w' } }),
    })
    const id = s.attach()
    await s.send(id, { kind: 'ready' })
    // 语言在面板创建之后变化（供应者即宿主当前生效语言的探针）
    lang = 'zh-cn'
    await s.send(id, { kind: 'ready' })
    const localeMsgs = s.sent.get(id)!.filter((m) => m.kind === 'locale.changed')
    expect(localeMsgs).toHaveLength(2)
    expect(localeMsgs[1]).toMatchObject({ lang: 'zh-cn', messages: { 'k.a': 'w' } })
  })

  it('未注入语言供应者时 ready 不补发 locale.changed（默认装配行为不变）', async () => {
    const s = setup()
    const id = s.attach()
    await s.send(id, { kind: 'ready' })
    expect(s.sent.get(id)!.some((m) => m.kind === 'locale.changed')).toBe(false)
  })
})

describe('edit.request 校验与写回', () => {
  it('baseVersion 匹配时应用变更并发 ack；其他面板收到 doc.changed', async () => {
    const s = setup()
    const idA = s.attach()
    const idB = s.attach()
    await readyPanel(s, idA)
    await readyPanel(s, idB)

    const change = { offset: 4, length: 0, text: '插入' }
    await s.send(idA, {
      kind: 'edit.request',
      sessionId: idA,
      docUri: DOC_URI,
      seq: 1,
      baseVersion: 1,
      changes: [change],
    })

    expect(s.doc.applyCalls).toEqual([[change]])
    // offset 4 是 '\n' 的位置：插入发生在换行符之前
    expect(s.doc.content).toBe('# 标题插入\n正文内容')
    const ack = s.sent.get(idA)!.find((m) => m.kind === 'edit.ack')
    expect(ack).toMatchObject({ kind: 'edit.ack', seq: 1, ok: true, version: 2 })
    const broadcast = s.sent.get(idB)!.find((m) => m.kind === 'doc.changed')
    expect(broadcast).toMatchObject({
      kind: 'doc.changed',
      version: 2,
      changes: [change],
      origin: 'external',
    })
  })

  it('重复 seq 不重复应用，但重发相同的 ack（幂等去重）', async () => {
    const s = setup()
    const id = s.attach()
    await readyPanel(s, id)
    const req = {
      kind: 'edit.request' as const,
      sessionId: id,
      docUri: DOC_URI,
      seq: 1,
      baseVersion: 1,
      changes: [{ offset: 0, length: 0, text: 'X' }],
    }
    await s.send(id, req)
    await s.send(id, req)
    expect(s.doc.applyCalls).toHaveLength(1)
    const acks = s.sent.get(id)!.filter((m) => m.kind === 'edit.ack')
    expect(acks).toHaveLength(2)
  })

  it('baseVersion 落后但区间未受影响时平移后应用', async () => {
    const s = setup()
    const id = s.attach()
    await readyPanel(s, id)
    // 第一个编辑在 offset 4 插入（版本 1→2），第二个请求仍基于版本 1，
    // 其编辑位置在插入点之后，应平移 +2 应用
    await s.send(id, {
      kind: 'edit.request', sessionId: id, docUri: DOC_URI, seq: 1, baseVersion: 1,
      changes: [{ offset: 4, length: 0, text: 'AB' }],
    })
    await s.send(id, {
      kind: 'edit.request', sessionId: id, docUri: DOC_URI, seq: 2, baseVersion: 1,
      changes: [{ offset: 7, length: 2, text: '替换' }],
    })
    expect(s.doc.applyCalls[1]).toEqual([{ offset: 9, length: 2, text: '替换' }])
    const ack2 = s.sent.get(id)!.filter((m) => m.kind === 'edit.ack')[1]
    expect(ack2).toMatchObject({ seq: 2, ok: true, version: 3 })
  })

  it('baseVersion 过期且区间被覆盖时拒绝并附全文（#4 起进入 conflict 暂停保留）', async () => {
    const s = setup()
    const id = s.attach()
    await readyPanel(s, id)
    await s.send(id, {
      kind: 'edit.request', sessionId: id, docUri: DOC_URI, seq: 1, baseVersion: 1,
      changes: [{ offset: 0, length: 3, text: '整段替换文案' }],
    })
    await s.send(id, {
      kind: 'edit.request', sessionId: id, docUri: DOC_URI, seq: 2, baseVersion: 1,
      changes: [{ offset: 1, length: 1, text: 'Y' }], // 落入第一个编辑的旧区间 [0,3)
    })
    expect(s.doc.applyCalls).toHaveLength(1)
    const ack2 = s.sent.get(id)!.filter((m) => m.kind === 'edit.ack')[1]
    expect(ack2).toMatchObject({ seq: 2, ok: false, reason: 'conflict' })
    if (ack2?.kind === 'edit.ack' && !ack2.ok) {
      expect(ack2.text).toBe(s.doc.content)
    }
  })

  it('applyChanges 失败时发 error ack', async () => {
    const s = setup()
    const id = s.attach()
    await readyPanel(s, id)
    s.doc.applyResult = false
    await s.send(id, {
      kind: 'edit.request', sessionId: id, docUri: DOC_URI, seq: 1, baseVersion: 1,
      changes: [{ offset: 0, length: 0, text: 'x' }],
    })
    const ack = s.sent.get(id)!.find((m) => m.kind === 'edit.ack')
    expect(ack).toMatchObject({ seq: 1, ok: false, reason: 'error' })
  })

  it('同面板连续两个请求串行处理：第二个基于第一个应用后的版本正确重定位', async () => {
    const s = setup('abcdef')
    const id = s.attach()
    await readyPanel(s, id)
    // 模拟 webview 乐观输入：两个请求几乎同时到达且 baseVersion 相同
    const p1 = s.send(id, {
      kind: 'edit.request', sessionId: id, docUri: DOC_URI, seq: 1, baseVersion: 1,
      changes: [{ offset: 0, length: 0, text: '一' }],
    })
    const p2 = s.send(id, {
      kind: 'edit.request', sessionId: id, docUri: DOC_URI, seq: 2, baseVersion: 1,
      changes: [{ offset: 6, length: 0, text: '尾' }],
    })
    await Promise.all([p1, p2])
    expect(s.doc.content).toBe('一abcdef尾')
    const acks = s.sent.get(id)!.filter((m) => m.kind === 'edit.ack')
    expect(acks).toHaveLength(2)
  })

  it('未知 sessionId 的消息被丢弃：不应用、不回应', async () => {
    const s = setup()
    s.attach()
    await s.session.handleWebviewMessage(
      {
        kind: 'edit.request', sessionId: '不存在', docUri: DOC_URI,
        seq: 1, baseVersion: 1, changes: [{ offset: 0, length: 0, text: 'x' }],
      },
      '不存在',
    )
    expect(s.doc.applyCalls).toHaveLength(0)
  })

  it('C-4：兜底确认后迟到的回流不作为外部变更重复广播', async () => {
    const s = setup('abcdef')
    const id = s.attach()
    await readyPanel(s, id)
    // 模拟 applyEdit resolve 与回流事件之间的竞态窗口：回流延迟到达
    s.doc.fireChangeOnApply = false
    await s.send(id, {
      kind: 'edit.request', sessionId: id, docUri: DOC_URI, seq: 1, baseVersion: 1,
      changes: [{ offset: 0, length: 0, text: 'X' }],
    })
    // 兜底确认路径已发 ok ack
    const ack = s.sent.get(id)!.find((m) => m.kind === 'edit.ack')
    expect(ack).toMatchObject({ seq: 1, ok: true })
    // 迟到的回流到达：识别为自家确认（已记录），不再广播给面板
    s.session.handleDocChanged([{ offset: 0, length: 0, text: 'X' }], 2)
    const broadcasts = s.sent.get(id)!.filter((m) => m.kind === 'doc.changed')
    expect(broadcasts).toHaveLength(0)
  })

  it('多段变更的回流以任意顺序到达均识别为自家确认（VSCode 回流为降序）', async () => {
    // #13 表格结构操作产生多段变更（删两行 + 插一行）；VSCode 对多段
    // WorkspaceEdit 的 onDidChangeTextDocument contentChanges 按偏移降序
    // 回流，而出站请求为升序——确认匹配必须与顺序无关，否则误判为外部
    // 变更广播回发起面板，造成自我冲突暂停
    const s = setup('AAAA\nBBBB\nCCCC\nDDDD\nEEEE\n')
    const id = s.attach()
    await readyPanel(s, id)
    // 回流延迟到达（真实 VSCode：applyEdit resolve 后才发事件），走兜底确认
    s.doc.fireChangeOnApply = false
    // 升序出站：删 [0,10)（两行）+ 在 15 处插入（CM6 合并相邻删除后的形态）
    const outbound = [
      { offset: 0, length: 10, text: '' },
      { offset: 15, length: 0, text: 'XXXX\n' },
    ]
    await s.send(id, {
      kind: 'edit.request', sessionId: id, docUri: DOC_URI, seq: 1, baseVersion: 1,
      changes: outbound,
    })
    const ack = s.sent.get(id)!.find((m) => m.kind === 'edit.ack')
    expect(ack).toMatchObject({ seq: 1, ok: true })
    // 回流以降序到达（真实 VSCode 形态）：不得广播 doc.changed 给发起面板
    const refluxDesc = [...outbound].reverse()
    s.session.handleDocChanged(refluxDesc, 2)
    const broadcasts = s.sent.get(id)!.filter((m) => m.kind === 'doc.changed')
    expect(broadcasts).toHaveLength(0)
  })

  it('结构非法的消息被静默丢弃', async () => {
    const s = setup()
    const id = s.attach()
    await readyPanel(s, id)
    await s.session.handleWebviewMessage({ kind: 'edit.request', seq: 1 }, id) // 缺字段
    await s.session.handleWebviewMessage('垃圾', id)
    await s.session.handleWebviewMessage(null, id)
    expect(s.doc.applyCalls).toHaveLength(0)
    const acks = s.sent.get(id)!.filter((m) => m.kind === 'edit.ack')
    expect(acks).toHaveLength(0)
  })
})

describe('外部变更广播与不写回保证', () => {
  it('无 pending 时文档事件广播给全部已 ready 面板', async () => {
    const s = setup()
    const idA = s.attach()
    const idB = s.attach()
    await readyPanel(s, idA)
    await readyPanel(s, idB)
    const changes = [{ offset: 0, length: 2, text: '改' }]
    s.doc.content = '改标题\n正文内容'
    s.doc.ver++
    s.session.handleDocChanged(changes, 2)
    for (const id of [idA, idB]) {
      const msg = s.sent.get(id)!.find((m) => m.kind === 'doc.changed')
      expect(msg).toMatchObject({ kind: 'doc.changed', version: 2, changes, origin: 'external' })
    }
  })

  it('R15-Standards：外部增量和本页确认只构造插入片段，不拆分或展开整份同步文档', async () => {
    const initial = '标题\n正文\n页尾'
    const external = '标题\n外部\n正文\n页尾'
    const s = setup(initial)
    const origin = s.attach(), peer = s.attach()
    await readyPanel(s, origin)
    await readyPanel(s, peer)
    // 粘贴历史另有权威全文核对；这里仅统计各面板同步基线的分配和展开。
    const observePasteHistory = vi.spyOn(PasteHistoryTracker.prototype, 'observe').mockReturnValue(undefined)
    const buildText = vi.spyOn(Text, 'of')
    const flattenText = vi.spyOn(Text.prototype, 'toString')
    try {
      const externalChanges = [{ offset: 3, length: 0, text: '外部\n' }]
      await s.doc.applyChanges(externalChanges)
      for (const id of [origin, peer]) {
        expect(s.sent.get(id)?.at(-1)).toMatchObject({ kind: 'doc.changed', version: 2, changes: externalChanges })
      }
      const ownChanges = [{ offset: external.length, length: 0, text: '!' }]
      await s.send(origin, { kind: 'edit.request', sessionId: origin, docUri: DOC_URI,
        seq: 1, baseVersion: 2, changes: ownChanges })
      expect(s.sent.get(origin)?.at(-1)).toMatchObject({ kind: 'edit.ack', version: 3, ok: true })
      expect(s.sent.get(peer)?.at(-1)).toMatchObject({ kind: 'doc.changed', version: 3, changes: ownChanges })
      expect(s.doc.getText()).toBe(external + '!')
      expect.soft(buildText.mock.calls.filter(([lines]) => lines.length > 2)).toEqual([])
      expect(flattenText).not.toHaveBeenCalled()
    } finally {
      buildText.mockRestore()
      flattenText.mockRestore()
      observePasteHistory.mockRestore()
    }
  })

  it('只发生 ready/init 期间从不写回文档（未编辑不产生内容变化）', async () => {
    const s = setup()
    const id = s.attach()
    await readyPanel(s, id)
    expect(s.doc.applyCalls).toHaveLength(0)
  })

  it('detach 后的面板不再收到任何消息', async () => {
    const s = setup()
    const id = s.attach()
    await readyPanel(s, id)
    s.session.detachPanel(id)
    s.doc.ver++
    s.session.handleDocChanged([], 2)
    const after = s.sent.get(id)!.length
    await s.send(id, { kind: 'ready' }).catch(() => undefined)
    expect(s.sent.get(id)!.length).toBe(after)
  })

  it('仅有未提交组合快照时关闭可取回；快照等于权威 LF 文本时正常关闭不误报', async () => {
    const notices: SessionNotice[] = []
    const s = setup('a\r\nb', { onNotice: (notice) => notices.push(notice) })
    const first = s.attach()
    await readyPanel(s, first)
    await s.send(first, { kind: 'conflict.report', sessionId: first, docUri: DOC_URI,
      version: 1, revision: 1, text: 'a\nb候选', compositionPending: true })
    s.session.detachPanel(first)
    expect(notices).toMatchObject([{ type: 'panel-closed-with-input', webviewText: 'a\nb候选' }])

    const second = s.attach()
    await readyPanel(s, second)
    await s.send(second, { kind: 'conflict.report', sessionId: second, docUri: DOC_URI,
      version: 1, revision: 1, text: 'a\nb候选', compositionPending: true })
    await s.send(second, { kind: 'conflict.report', sessionId: second, docUri: DOC_URI,
      version: 1, revision: 2, text: 'a\nb', compositionPending: false })
    s.session.detachPanel(second)
    expect(notices).toHaveLength(1)

    const equalLf = s.attach()
    await readyPanel(s, equalLf)
    await s.send(equalLf, { kind: 'conflict.report', sessionId: equalLf, docUri: DOC_URI,
      version: 1, revision: 1, text: 'a\nb', compositionPending: true })
    s.session.detachPanel(equalLf)
    expect(notices).toHaveLength(1)

    const staleOrdinary = s.attach()
    await readyPanel(s, staleOrdinary)
    await s.send(staleOrdinary, { kind: 'conflict.report', sessionId: staleOrdinary, docUri: DOC_URI,
      version: 1, revision: 1, text: '旧快照' })
    s.session.detachPanel(staleOrdinary)
    expect(notices).toHaveLength(1)
  })

  it('组合基线后的候选增量依次更新快照，关闭时取回最新文本', async () => {
    const notices: SessionNotice[] = []
    const s = setup('a\r\nb', { onNotice: (notice) => notices.push(notice) })
    const id = s.attach()
    await readyPanel(s, id)
    await s.send(id, { kind: 'conflict.report', sessionId: id, docUri: DOC_URI,
      version: 1, revision: 1, text: 'a\nb', compositionPending: true })
    await s.send(id, { kind: 'composition.changed', sessionId: id, docUri: DOC_URI,
      revision: 2, changes: [{ offset: 3, length: 0, text: 'n' }] })
    await s.send(id, { kind: 'composition.changed', sessionId: id, docUri: DOC_URI,
      revision: 3, changes: [{ offset: 3, length: 1, text: '你' }] })
    s.session.detachPanel(id)
    expect(notices).toMatchObject([{ type: 'panel-closed-with-input', webviewText: 'a\nb你' }])
  })

  it('另一面板阻塞请求队列时，组合提交后立即关闭仍可取回；确认后正常关闭不误报', async () => {
    const source = 'a|b|c\n---|---|---\n | | \n'
    const final = 'a|b|c\n---|---|---\n| | | 你|\n'
    const rowFrom = source.indexOf(' | | ')
    const notices: SessionNotice[] = []
    const s = setup(source, { onNotice: (notice) => notices.push(notice) })
    const blocker = s.attach()
    const editing = s.attach()
    await readyPanel(s, blocker)
    await readyPanel(s, editing)
    const gate = s.doc.holdNextApply()
    void s.send(blocker, { kind: 'edit.request', sessionId: blocker, docUri: DOC_URI,
      seq: 1, baseVersion: 1, changes: [{ offset: 0, length: 0, text: 'X' }] })
    await new Promise((resolve) => setTimeout(resolve, 0)) // 第一面板占住 DocumentSession.queue
    await s.send(editing, { kind: 'conflict.report', sessionId: editing, docUri: DOC_URI,
      version: 1, revision: 1, text: final, compositionPending: true })
    void s.send(editing, { kind: 'edit.request', sessionId: editing, docUri: DOC_URI,
      seq: 1, baseVersion: 1, changes: [{ offset: rowFrom, length: 5, text: '| | | 你|' }] })
    await s.send(editing, { kind: 'conflict.report', sessionId: editing, docUri: DOC_URI,
      version: 1, revision: 2, text: final, compositionPending: false })
    s.session.detachPanel(editing)
    expect(notices).toMatchObject([{ type: 'panel-closed-with-input', webviewText: final }])
    gate.release()

    const confirmedNotices: SessionNotice[] = []
    const confirmed = setup(source, { onNotice: (notice) => confirmedNotices.push(notice) })
    const id = confirmed.attach()
    await readyPanel(confirmed, id)
    await confirmed.send(id, { kind: 'conflict.report', sessionId: id, docUri: DOC_URI,
      version: 1, revision: 1, text: final, compositionPending: true })
    await confirmed.send(id, { kind: 'edit.request', sessionId: id, docUri: DOC_URI,
      seq: 1, baseVersion: 1, changes: [{ offset: rowFrom, length: 5, text: '| | | 你|' }] })
    await confirmed.send(id, { kind: 'conflict.report', sessionId: id, docUri: DOC_URI,
      version: 1, revision: 2, text: final, compositionPending: false })
    confirmed.session.detachPanel(id)
    expect(confirmed.doc.getText()).toBe(final)
    expect(confirmedNotices).toHaveLength(0)
  })

  it('已确认 seq 在另一面板阻塞队列时重传，立即关闭不误报未确认输入', async () => {
    const notices: SessionNotice[] = []
    const s = setup('abc', { onNotice: (notice) => notices.push(notice) })
    const editing = s.attach()
    const blocker = s.attach()
    await readyPanel(s, editing)
    await readyPanel(s, blocker)
    const savedRequest = { kind: 'edit.request' as const, sessionId: editing, docUri: DOC_URI,
      seq: 1, baseVersion: 1, changes: [{ offset: 3, length: 0, text: '已保存' }] }
    await s.send(editing, savedRequest)
    expect(s.doc.getText()).toBe('abc已保存')
    expect(s.sent.get(editing)?.at(-1)).toMatchObject({ kind: 'edit.ack', seq: 1, ok: true })

    const gate = s.doc.holdNextApply()
    void s.send(blocker, { kind: 'edit.request', sessionId: blocker, docUri: DOC_URI,
      seq: 1, baseVersion: s.doc.ver, changes: [{ offset: 0, length: 0, text: 'X' }] })
    await new Promise((resolve) => setTimeout(resolve, 0))
    void s.send(editing, savedRequest) // 已保存请求重传，不应重新登记为未确认输入
    s.session.detachPanel(editing)
    expect(notices).toHaveLength(0)
    gate.release()
  })

  it('未确认 seq 在另一面板阻塞队列时重复到达，关闭仍可取回输入', async () => {
    const notices: SessionNotice[] = []
    const s = setup('abc', { onNotice: (notice) => notices.push(notice) })
    const blocker = s.attach()
    const editing = s.attach()
    await readyPanel(s, blocker)
    await readyPanel(s, editing)
    const gate = s.doc.holdNextApply()
    void s.send(blocker, { kind: 'edit.request', sessionId: blocker, docUri: DOC_URI,
      seq: 1, baseVersion: 1, changes: [{ offset: 0, length: 0, text: 'X' }] })
    await new Promise((resolve) => setTimeout(resolve, 0))
    const unsavedRequest = { kind: 'edit.request' as const, sessionId: editing, docUri: DOC_URI,
      seq: 1, baseVersion: 1, changes: [{ offset: 3, length: 0, text: '待取回' }] }
    void s.send(editing, unsavedRequest)
    void s.send(editing, unsavedRequest)
    s.session.detachPanel(editing)
    expect(notices).toMatchObject([{ type: 'panel-closed-with-input', fragments: ['待取回'] }])
    gate.release()
  })
})

describe('CRLF 文档的换行协调（CM6 端统一 LF）', () => {
  it.each([
    { text: '', late: false }, { text: '单行', late: false },
    { text: '', late: true }, { text: '单行', late: true },
  ])('尚无换行的 CRLF 文档 $text（迟到回流：$late）首次多行粘贴不向来源面板回放', async ({ text, late }) => {
    const s = setup(text)
    s.doc.eol = 2
    s.doc.fireChangeOnApply = !late
    // VSCode WorkspaceEdit 按 TextDocument.eol 规范化插入文本，再发回流事件。
    const apply = s.doc.applyChanges.bind(s.doc)
    s.doc.applyChanges = (changes) => apply(changes.map(c => ({ ...c, text: c.text.replace(/\r?\n/g, '\r\n') })))
    const source = s.attach(), observer = s.attach()
    await readyPanel(s, source)
    await readyPanel(s, observer)
    s.sent.get(source)!.length = 0
    s.sent.get(observer)!.length = 0

    await s.send(source, {
      kind: 'edit.request', sessionId: source, docUri: DOC_URI, seq: 1, baseVersion: 1,
      changes: [{ offset: text.length, length: 0, text: '甲\n乙' }],
    })
    if (late) s.session.handleDocChanged([{ offset: text.length, length: 0, text: '甲\r\n乙' }], 2)

    expect(s.doc.content).toBe(text + '甲\r\n乙')
    expect(s.sent.get(source)).toEqual([{ kind: 'edit.ack', seq: 1, ok: true, version: 2 }])
    expect(s.sent.get(observer)).toEqual([{
      kind: 'doc.changed', version: 2, origin: 'external',
      changes: [{ offset: text.length, length: 0, text: '甲\n乙' }],
    }])
  })
  function setupCrlf() {
    const s = setup('# 标题\r\n正文内容\r\n第三行')
    return s
  }

  it('init 发送 LF 化全文', async () => {
    const s = setupCrlf()
    const id = s.attach()
    const init = await readyPanel(s, id)
    expect(init).toMatchObject({ kind: 'init', text: '# 标题\n正文内容\n第三行' })
  })

  it('webview 的 LF 编辑转换为宿主坐标与 CRLF 文本后应用', async () => {
    const s = setupCrlf()
    const id = s.attach()
    await readyPanel(s, id)
    // LF 文档 '# 标题\n正文内容\n第三行'：在第二行行首（LF offset 5）插入
    await s.send(id, {
      kind: 'edit.request', sessionId: id, docUri: DOC_URI, seq: 1, baseVersion: 1,
      changes: [{ offset: 5, length: 0, text: '新行\n' }],
    })
    // 宿主坐标：第二行行首 = 5 + 1（越过首个 CRLF）= 6；文本换行还原 CRLF
    expect(s.doc.applyCalls).toEqual([[{ offset: 6, length: 0, text: '新行\r\n' }]])
    expect(s.doc.content).toBe('# 标题\r\n新行\r\n正文内容\r\n第三行')
  })

  it('外部变更广播给 webview 前转换为 LF 坐标与文本', async () => {
    const s = setupCrlf()
    const id = s.attach()
    await readyPanel(s, id)
    // 宿主侧变更：在宿主 offset 5 插入 'X\r\nY'（LF 侧应为 offset 4、text 'X\nY'）
    const applied = [{ offset: 5, length: 0, text: 'X\r\nY' }]
    s.doc.content = applyToText(s.doc.content, applied)
    s.doc.ver++
    s.session.handleDocChanged(applied, s.doc.ver)
    const msg = s.sent.get(id)!.find((m) => m.kind === 'doc.changed')
    expect(msg).toMatchObject({
      kind: 'doc.changed',
      changes: [{ offset: 4, length: 0, text: 'X\nY' }],
      origin: 'external',
    })
  })

  it('C-1：行尾分布变化期间的迟到请求在 LF 空间重定位（LF 形态 no-op 不被当作平移）', async () => {
    // 宿主 "a\nb\nc" v1 → 外部把第一行行尾改为 CRLF（v2，LF 空间是 no-op）
    // → 迟到请求基于 v1 在 LF offset 2（'b' 前）插 X，期望 "a\r\nXb\nc"
    const s = setup('a\nb\nc')
    const id = s.attach()
    await readyPanel(s, id)
    s.doc.content = 'a\r\nb\nc'
    s.doc.ver++
    s.session.handleDocChanged([{ offset: 1, length: 1, text: '\r\n' }], 2)
    await s.send(id, {
      kind: 'edit.request', sessionId: id, docUri: DOC_URI, seq: 1, baseVersion: 1,
      changes: [{ offset: 2, length: 0, text: 'X' }],
    })
    expect(s.doc.applyCalls).toEqual([[{ offset: 3, length: 0, text: 'X' }]])
    expect(s.doc.content).toBe('a\r\nXb\nc')
    const ack = s.sent.get(id)!.find((m) => m.kind === 'edit.ack')
    expect(ack).toMatchObject({ seq: 1, ok: true })
  })

  it('C-1：CRLF 化行尾期间的非 no-op 变更同样以 LF 空间重定位（多行尾混合场景）', async () => {
    // v1 "a\nb\nc\n"（LF）→ v2 外部把前两个行尾统一为 CRLF → 迟到请求在
    // v1 的 LF offset 5（'c' 后的换行前？即 'c' 与末行尾之间）替换 'c' 为 'Z'
    const s = setup('a\nb\nc\n')
    const id = s.attach()
    await readyPanel(s, id)
    // 宿主 v2 = "a\r\nb\r\nc\n"：两笔替换（\n → \r\n）
    s.doc.content = 'a\r\nb\r\nc\n'
    s.doc.ver++
    s.session.handleDocChanged(
      [
        { offset: 1, length: 1, text: '\r\n' },
        { offset: 3, length: 1, text: '\r\n' },
      ],
      2,
    )
    // v1 LF 坐标：'c' 在 offset 4；替换 [4,5) 'c'→'Z'
    await s.send(id, {
      kind: 'edit.request', sessionId: id, docUri: DOC_URI, seq: 1, baseVersion: 1,
      changes: [{ offset: 4, length: 1, text: 'Z' }],
    })
    // 宿主 v2 中 'c' 位于 host offset 6；期望 "a\r\nb\r\nZ\n"
    expect(s.doc.content).toBe('a\r\nb\r\nZ\n')
  })
})

describe('view.state 诊断缓存', () => {
  it('缓存最近一次 view.state 并可按面板读取', async () => {
    const s = setup()
    const id = s.attach()
    await readyPanel(s, id)
    await s.send(id, {
      kind: 'view.state', text: '# t', docLength: 4, lineCount: 1, renderedLines: 12,
    })
    expect(s.session.getViewState(id)).toMatchObject({ renderedLines: 12, text: '# t' })
    expect(s.session.getViewState('other')).toBeUndefined()
  })
})

describe('view.state 回报回调（#38 模式编排数据源）', () => {
  it('view.state 缓存后触发 onViewState：携带 sessionId 与完整回报', async () => {
    const seen: Array<{ sessionId: string; viewMode?: string }> = []
    const s = setup('# 标题\n', {
      onViewState: (sessionId, state) => seen.push({ sessionId, viewMode: state.viewMode }),
    })
    const id = s.attach()
    await readyPanel(s, id)
    await s.send(id, {
      kind: 'view.state',
      text: '# 标题\n',
      docLength: 5,
      lineCount: 2,
      renderedLines: 2,
      viewMode: 'reading',
    })
    expect(seen).toEqual([{ sessionId: id, viewMode: 'reading' }])
    // 未注入回调时不产生副作用（缺省可选）
    const plain = setup('# 标题\n')
    const pid = plain.attach()
    await readyPanel(plain, pid)
    await plain.send(pid, {
      kind: 'view.state', text: '# 标题\n', docLength: 5, lineCount: 2, renderedLines: 2,
    })
    expect(plain.session.getViewState(pid)).toBeDefined()
  })
})

describe('来源编辑队列的读写边界', () => {
  const edit = (s: ReturnType<typeof setup>, id: string, seq: number, offset: number, text: string) =>
    s.send(id, { kind: 'edit.request', sessionId: id, docUri: DOC_URI, seq, baseVersion: s.doc.ver,
      changes: [{ offset, length: 0, text }] })

  it('whenEditsSettled 等待期间新入队的编辑也必须落到权威正文', async () => {
    const s = setup('abc')
    const a = s.attach(), b = s.attach()
    await readyPanel(s, a)
    await readyPanel(s, b)
    let releaseFirst!: () => void, releaseSecond!: () => void
    const first = new Promise<void>((resolve) => { releaseFirst = resolve })
    const second = new Promise<void>((resolve) => { releaseSecond = resolve })
    const apply = s.doc.applyChanges.bind(s.doc)
    vi.spyOn(s.doc, 'applyChanges')
      .mockImplementationOnce(async (changes) => { await first; return apply(changes) })
      .mockImplementationOnce(async (changes) => { await second; return apply(changes) })
    const q1 = edit(s, a, 1, 3, '1')
    let settled = false
    const drained = s.session.whenEditsSettled().then(() => { settled = true })
    const q2 = edit(s, b, 1, 0, '2')
    try {
      releaseFirst()
      await q1
      await new Promise<void>((resolve) => setImmediate(resolve))
      expect(s.doc.content).toBe('abc1')
      expect(settled).toBe(false)
    } finally { releaseFirst(); releaseSecond() }
    await Promise.all([q2, drained])
    expect(s.doc.content).toBe('2abc1')
  })

  it('runAfterEdits 独占到异步回调结束，回调失败不截断后续编辑', async () => {
    const s = setup('abc')
    const id = s.attach()
    await readyPanel(s, id)
    const earlier = edit(s, id, 1, 0, '1')
    let release!: () => void
    const approved = new Promise<void>((resolve) => { release = resolve })
    const check = vi.fn(async () => {
      const textAtDecision = s.doc.content
      await approved
      throw new Error(textAtDecision)
    })
    const decision = s.session.runAfterEdits(check)
    const failed = expect(decision).rejects.toThrow('1abc')
    const later = edit(s, id, 2, 3, '2')
    try {
      await earlier
      await new Promise<void>((resolve) => setImmediate(resolve))
      expect(check).toHaveBeenCalledOnce()
      expect(s.doc.content).toBe('1abc')
    } finally { release() }
    await failed
    await later
    expect(s.doc.content).toBe('1abc2')
  })
})

describe('V01 历史探针与会话写回', () => {
  async function holdProbeWrite() {
    const doc = new FakeDoc('')
    const target = {
      uri: { toString: () => DOC_URI },
      get version() { return doc.version },
      getText: () => doc.getText(),
    } as TextDocument
    const hub = new AddonHistoryProbeHub({
      ensureSession: async () => ({ session, doc: target }),
      isActiveCustomEditor: () => false,
      isActiveNativeEditor: () => false,
      executeNativeHistory: async () => false,
      runNativeHistory: async () => undefined,
    })
    const session: DocumentSession = new DocumentSession(hub.wrapPort(doc, target), { docUri: DOC_URI })
    doc.onDocChanged((changes, version) => session.handleDocChanged(changes, version))
    const apply = doc.applyChanges.bind(doc)
    let release!: () => void
    const pending = new Promise<void>((resolve) => { release = resolve })
    doc.applyChanges = async (changes) => {
      const ok = await apply(changes)
      await pending
      return ok
    }
    await hub.attach(DOC_URI)
    vi.useFakeTimers()
    function dispose() {
      release()
      hub.dispose()
      session.dispose()
      vi.useRealTimers()
    }
    return { hub, doc, release, dispose }
  }

  it('回流先发出 ack 时，等原子提交写回记账后再对位并接纳同组提交', async () => {
    const { hub, doc, release, dispose } = await holdProbeWrite()
    try {
      const a = hub.submit(DOC_URI, { opId: 'A', atomic: true, changes: [{ offset: 0, length: 0, text: 'a' }] })
      await vi.advanceTimersByTimeAsync(100)
      expect(doc.getText()).toBe('a')
      expect(hub.state(DOC_URI).entries).toEqual([])
      const b = hub.submit(DOC_URI, { opId: 'B', atomic: false, changes: [{ offset: 1, length: 0, text: 'b' }] })
      release()
      await vi.runAllTimersAsync()
      const first = await a
      if (!first.ok) throw new Error(first.reason)
      expect(first).toMatchObject({ opId: 'A', ackVersion: 2 })
      await expect(b).resolves.toMatchObject({ ok: true, opId: 'B', ackVersion: 3, groupId: first.groupId })
      expect(hub.state(DOC_URI).entries).toMatchObject([
        { owner: 'addon', opId: 'A', versionAfter: 2 },
        { owner: 'addon', opId: 'B', versionAfter: 3 },
      ])
    } finally {
      dispose()
    }
  })

  it('A 等待超时后迟到的写回仍归 A，不能占用排队中同形编辑 B 的意图', async () => {
    const { hub, doc, release, dispose } = await holdProbeWrite()
    try {
      const changes = [{ offset: 0, length: 0, text: 'a' }]
      const a = hub.submit(DOC_URI, { opId: 'A', atomic: true, changes })
      const b = hub.submit(DOC_URI, { opId: 'B', atomic: true, changes })
      await vi.advanceTimersByTimeAsync(5100)
      await expect(a).resolves.toEqual({ ok: false, opId: 'A', reason: 'ack-timeout' })
      expect(doc.getText()).toBe('a')
      release()
      await vi.runAllTimersAsync()
      expect(doc.getText()).toBe('aa')
      expect(hub.state(DOC_URI).entries).toMatchObject([
        { owner: 'addon', opId: 'A', versionAfter: 2 },
        { owner: 'addon', opId: 'B', versionAfter: 3 },
      ])
      await expect(b).resolves.toMatchObject({ ok: true, opId: 'B', ackVersion: 3 })
    } finally {
      dispose()
    }
  })
})

describe('history.request（撤销/重做转发到权威栈）', () => {
  async function holdTypingHistory(op: 'undo' | 'redo') {
    const doc = new FakeDoc('P')
    const history: AddonHistoryCoordinator = new AddonHistoryCoordinator({
      originAt: () => undefined,
      enqueueHistory: (action, task) => session.enqueueHistory(action, task),
    }, { version: doc.version })
    let reason: 'undo' | 'redo' | undefined
    const groups: number[] = []
    const group = async (action: 'undo' | 'redo', steps: number) => {
      reason = action
      groups.push(steps)
      for (let i = 0; i < steps; i++) {
        if (!history.canExecuteHistoryStep(action, steps - i, doc.version) || !await doc[action]()) {
          return { executedSteps: i, aborted: 'version-mismatch' as const }
        }
      }
      return { executedSteps: steps }
    }
    const session: DocumentSession = new DocumentSession(Object.assign(doc, {
      undoGroup: (steps: number) => group('undo', steps),
      redoGroup: (steps: number) => group('redo', steps),
    }), { docUri: DOC_URI, runTypingHistory: (action, run) => history.runTypingHistory(action, run) })
    doc.onDocChanged((changes, version) => {
      const historySpan = session.handleDocChanged(changes, version, reason)
      history.observeChange({ version, reason, historySpan, typingKey: session.typingKeyAtVersion(version) })
    })
    const id = session.attachPanel({ send: () => {} })
    const request = (action: 'undo' | 'redo') => session.handleWebviewMessage({ kind: 'history.request', op: action }, id)
    await session.handleWebviewMessage({ kind: 'ready' }, id)
    for (const [i, text] of Array.from('abcd').entries()) {
      await session.handleWebviewMessage({ kind: 'edit.request', sessionId: id, docUri: DOC_URI,
        seq: i + 1, baseVersion: doc.version, changes: [{ offset: i + 1, length: 0, text }], typingSegment: 1 }, id)
    }
    if (op === 'redo') {
      reason = 'undo'
      await request('undo')
      groups.length = 0
    }
    reason = op
    let release!: () => void
    const gate = new Promise<void>(resolve => { release = resolve })
    const held = session.runAfterEdits(() => gate)
    const native = async (action: 'undo' | 'redo') => {
      reason = action
      expect(await doc[action]()).toBe(true)
    }
    const drain = async () => {
      release()
      await held
      await session.whenEditsSettled()
    }
    return { doc, history, request, native, groups, drain }
  }

  it.each(['undo', 'redo'] as const)('原生 %s 后的补完不占用排在前面的 Live 请求，二者共同完成当前段', async op => {
    const { doc, history, request, native, groups, drain } = await holdTypingHistory(op)
    const live = request(op)
    try {
      await native(op) // 原生单步先到；补完排在 Live 请求之后
      await Promise.resolve()
    } finally {
      await drain()
    }
    await live
    expect(doc.content).toBe(op === 'undo' ? 'P' : 'Pabcd')
    expect(groups).toEqual([3])
    expect(history.lost).toBe(false)
    expect(history.planCompletion(op === 'undo' ? 'redo' : 'undo')).toEqual({ steps: 4 })
  })

  it.each(['undo', 'redo'] as const)('队列等待中原生 %s 已被反向操作抵消，不再重放整段', async op => {
    const { doc, history, native, groups, drain } = await holdTypingHistory(op)
    const before = doc.content
    try {
      await native(op)
      await native(op === 'undo' ? 'redo' : 'undo')
      expect(doc.content).toBe(before)
    } finally {
      await drain()
    }
    expect(doc.content).toBe(before)
    expect(groups).toEqual([])
    expect(history.lost).toBe(false)
    expect(history.planCompletion(op)).toEqual({ steps: 4 })
  })

  it.each(['undo', 'redo'] as const)('原生 %s 连续两步后反向一步，只补最后方向剩余的一步', async op => {
    const { doc, history, native, groups, drain } = await holdTypingHistory(op)
    const before = doc.content
    try {
      await native(op)
      await native(op)
      await native(op === 'undo' ? 'redo' : 'undo')
    } finally {
      await drain()
    }
    expect(groups).toEqual([1])
    expect(doc.content).toBe(before)
    expect(history.lost).toBe(false)
  })

  it('同向原生撤销推进时，保留排队位置并重算剩余步数', async () => {
    const { doc, history, native, groups, drain } = await holdTypingHistory('undo')
    try {
      await native('undo')
      await native('undo')
    } finally {
      await drain()
    }
    expect(groups).toEqual([2])
    expect(doc.content).toBe('P')
    expect(history.lost).toBe(false)
  })

  it('源码 xy 合并为一次撤销后，Live 仍整段撤销 abc、保留 P；重做也按实际宿主单位', async () => {
    const s = setup('')
    const id = s.attach()
    await readyPanel(s, id)
    const history = new AddonHistoryCoordinator({
      originAt: () => undefined,
      enqueueHistory: async () => { throw new Error('显式整段操作不应再补撤') },
    }, { version: s.doc.version })
    const observe = (changes: SerChange[], version: number, reason?: 'undo' | 'redo') => {
      const historySpan = s.session.handleDocChanged(changes, version, reason)
      history.observeChange({ version, reason, historySpan, typingKey: s.session.typingKeyAtVersion(version) })
    }
    s.doc.onDocChanged(observe)
    await editOnce(s, id, 1, 'P')
    for (const [i, text] of Array.from('abc').entries()) {
      await s.send(id, { kind: 'edit.request', sessionId: id, docUri: DOC_URI, seq: i + 2,
        baseVersion: s.doc.version, changes: [{ offset: i + 1, length: 0, text }], typingSegment: 1 })
    }
    const change = (offset: number, length: number, text: string, reason?: 'undo' | 'redo') => {
      const changes = [{ offset, length, text }]
      s.doc.content = applyToText(s.doc.content, changes)
      observe(changes, ++s.doc.ver, reason)
    }
    change(4, 0, 'x')
    change(5, 0, 'y')
    change(4, 2, '', 'undo')
    expect(history.planCompletion('undo')).toEqual({ steps: 3 })
    await history.runTypingHistory('undo', async steps => {
      for (let i = 0; i < steps; i++) change(s.doc.content.length - 1, 1, '', 'undo')
      return { executedSteps: steps }
    })
    expect(s.doc.content).toBe('P')
    expect(history.planCompletion('undo')).toEqual({ steps: 0 })
    await history.runTypingHistory('redo', async steps => {
      for (const text of 'abc') change(s.doc.content.length, 0, text, 'redo')
      return { executedSteps: steps }
    })
    change(4, 0, 'xy', 'redo')
    expect(s.doc.content).toBe('Pabcxy')
    expect(history.planCompletion('redo')).toEqual({ reject: 'empty' })
    expect(history.lost).toBe(false)
  })

  it('连按两次按段推进，撤销和重做每段只回显一个净增量，不跨 CRLF 或相邻段', async () => {
    const doc = new FakeDoc('甲\r\n')
    const sent: HostToWebview[] = []
    const history: AddonHistoryCoordinator = new AddonHistoryCoordinator({
      originAt: () => undefined,
      enqueueHistory: (op, task) => session.enqueueHistory(op, task),
    }, { version: doc.version })
    const group = async (op: 'undo' | 'redo', steps: number) => {
      let executedSteps = 0
      while (executedSteps < steps && await doc[op]()) executedSteps++
      return { executedSteps }
    }
    const session: DocumentSession = new DocumentSession(Object.assign(doc, {
      undoGroup: (steps: number) => group('undo', steps),
      redoGroup: (steps: number) => group('redo', steps),
    }), {
      docUri: DOC_URI,
      runTypingHistory: (op, run) => history.runTypingHistory(op, run),
    })
    let reason: 'undo' | 'redo' | undefined
    doc.onDocChanged((changes, version) => {
      session.handleDocChanged(changes, version, reason)
      history.observeChange({ version, reason, typingKey: session.typingKeyAtVersion(version) })
    })
    const id = session.attachPanel({ send: m => sent.push(m) })
    await session.handleWebviewMessage({ kind: 'ready' }, id)
    for (const [i, text] of Array.from('abcd').entries()) {
      await session.handleWebviewMessage({
        kind: 'edit.request', sessionId: id, docUri: DOC_URI, seq: i + 1, baseVersion: doc.version,
        changes: [{ offset: i + 2, length: 0, text }], typingSegment: i < 2 ? 1 : 2,
      }, id)
    }
    const request = (op: 'undo' | 'redo') => session.handleWebviewMessage({ kind: 'history.request', op }, id)
    reason = 'undo'
    await Promise.all([request('undo'), request('undo')])
    await session.whenEditsSettled()
    expect(doc.content).toBe('甲\r\n')
    reason = 'redo'
    await Promise.all([request('redo'), request('redo')])
    expect(doc.content).toBe('甲\r\nabcd')
    expect(sent.filter(m => m.kind === 'doc.changed')).toMatchObject([
      { reason: 'undo', version: 7, revealHistory: true, changes: [{ offset: 4, length: 2, text: '' }] },
      { reason: 'undo', version: 9, revealHistory: true, changes: [{ offset: 2, length: 2, text: '' }] },
      { reason: 'redo', version: 11, revealHistory: true, changes: [{ offset: 2, length: 0, text: 'ab' }] },
      { reason: 'redo', version: 13, revealHistory: true, changes: [{ offset: 4, length: 0, text: 'cd' }] },
    ])
    expect(history.lost).toBe(false)
  })

  async function editOnce(s: ReturnType<typeof setup>, id: string, seq: number, text: string) {
    await s.send(id, {
      kind: 'edit.request', sessionId: id, docUri: DOC_URI, seq, baseVersion: s.doc.ver,
      changes: [{ offset: s.doc.content.length, length: 0, text }],
    })
  }

  it('undo 请求调用 port.undo，逆变更作为外部变更广播给发起面板', async () => {
    const s = setup('abc')
    const id = s.attach()
    await readyPanel(s, id)
    await editOnce(s, id, 1, 'X') // 'abcX' v2
    const ackCountBefore = s.sent.get(id)!.filter((m) => m.kind === 'edit.ack').length
    await s.send(id, { kind: 'history.request', op: 'undo' })
    expect(s.doc.undoCalls).toBe(1)
    expect(s.doc.content).toBe('abc')
    const msgs = s.sent.get(id)!
    const changed = msgs.filter((m) => m.kind === 'doc.changed').at(-1)
    expect(changed).toMatchObject({
      kind: 'doc.changed',
      version: 3,
      changes: [{ offset: 3, length: 1, text: '' }],
      origin: 'external',
    })
    // undo 不产生新 ack（不把逆变更误判为本会话编辑确认，防回声）
    expect(msgs.filter((m) => m.kind === 'edit.ack')).toHaveLength(ackCountBefore)
  })

  it('redo 请求调用 port.redo 并把正向变更广播给面板', async () => {
    const s = setup('abc')
    const id = s.attach()
    await readyPanel(s, id)
    await editOnce(s, id, 1, 'X')
    await s.send(id, { kind: 'history.request', op: 'undo' })
    await s.send(id, { kind: 'history.request', op: 'redo' })
    expect(s.doc.redoCalls).toBe(1)
    expect(s.doc.content).toBe('abcX')
    const changed = s.sent.get(id)!.filter((m) => m.kind === 'doc.changed').at(-1)
    expect(changed).toMatchObject({
      kind: 'doc.changed',
      changes: [{ offset: 3, length: 0, text: 'X' }],
      origin: 'external',
    })
  })

  it('history 请求排在在途 edit.request 之后：编辑先应用再撤销', async () => {
    const s = setup('abc')
    const id = s.attach()
    await readyPanel(s, id)
    const p1 = editOnce(s, id, 1, 'X')
    const p2 = s.send(id, { kind: 'history.request', op: 'undo' })
    await Promise.all([p1, p2])
    expect(s.doc.undoCalls).toBe(1)
    // 编辑应用后立即被撤销：文本回到原文，且 undo 的逆变更广播出去
    expect(s.doc.content).toBe('abc')
  })

  it('排队撤销期间切换同文档分栏：发起栏定位，宿主直接重做才跟随活动栏', async () => {
    const s = setup('abc')
    const left = s.attach()
    const right = s.attach()
    await readyPanel(s, left)
    await readyPanel(s, right)
    await editOnce(s, left, 1, 'X')
    let activePanel = left
    s.doc.onDocChanged((changes, version) => s.session.handleDocChanged(changes, version, 'undo', activePanel))
    let release!: () => void
    const gate = new Promise<void>(resolve => { release = resolve })
    const queuedAhead = s.session.runAfterEdits(() => gate)
    const undo = s.send(left, { kind: 'history.request', op: 'undo' })
    activePanel = right
    release()
    await Promise.all([queuedAhead, undo])
    const last = (id: string) => s.sent.get(id)!.at(-1)
    expect(last(left)).toMatchObject({ kind: 'doc.changed', reason: 'undo', revealHistory: true })
    expect(last(right)).toMatchObject({ kind: 'doc.changed', reason: 'undo' })
    expect(last(right)).not.toHaveProperty('revealHistory')

    s.doc.onDocChanged((changes, version) => s.session.handleDocChanged(changes, version, 'redo', activePanel))
    await s.doc.redo()
    expect(last(left)).not.toHaveProperty('revealHistory')
    expect(last(right)).toMatchObject({ kind: 'doc.changed', reason: 'redo', revealHistory: true })
  })

  it('多个已入队的历史请求全部结束（含拒绝）才通知一次面板可休眠', async () => {
    const onPanelIdle = vi.fn()
    const s = setup('abc', { onPanelIdle })
    const id = s.attach()
    await readyPanel(s, id)
    let finishUndo!: (value: boolean) => void
    vi.spyOn(s.doc, 'undo').mockReturnValueOnce(new Promise((resolve) => { finishUndo = resolve }))
    vi.spyOn(s.doc, 'redo').mockResolvedValueOnce(false)
    const undo = s.send(id, { kind: 'history.request', op: 'undo' })
    const redo = s.send(id, { kind: 'history.request', op: 'redo' })
    try {
      expect(s.session.canHibernatePanel(id)).toBe(false)
      expect(onPanelIdle).not.toHaveBeenCalled()
    } finally {
      finishUndo(true)
      await Promise.all([undo, redo])
    }
    expect(s.session.canHibernatePanel(id)).toBe(true)
    expect(onPanelIdle.mock.calls).toEqual([[id]])
  })

  it('非法 op 的 history.request 被协议校验整体丢弃', async () => {
    const s = setup('abc')
    const id = s.attach()
    await readyPanel(s, id)
    await s.session.handleWebviewMessage({ kind: 'history.request', op: 'wrong' }, id)
    expect(s.doc.undoCalls + s.doc.redoCalls).toBe(0)
  })

  it('未 ready 面板的 history.request 被忽略', async () => {
    const s = setup('abc')
    const id = s.attach()
    await s.session.handleWebviewMessage({ kind: 'history.request', op: 'undo' }, id)
    expect(s.doc.undoCalls).toBe(0)
  })
})

describe('B-2：暂停面板重载后的冲突快照来源', () => {
  async function suspendPanel(s: ReturnType<typeof setup>, id: string) {
    // 外部覆盖原文区间，使后续基于旧版本的请求不可安全重定位
    s.doc.content = '外部全文'
    s.doc.ver++
    s.session.handleDocChanged([{ offset: 0, length: 2, text: '外部全文' }], s.doc.ver)
    await s.send(id, {
      kind: 'edit.request', sessionId: id, docUri: DOC_URI, seq: 1, baseVersion: 1,
      changes: [{ offset: 0, length: 1, text: '本' }],
    })
    expect(s.session.getConflictState(id)?.suspended).toBe(true)
  }

  it('ready 重发 init 后 reloaded 置位：宿主快照不被重载冲掉，resume 清除标记', async () => {
    const s = setup('草稿')
    const id = s.attach()
    await readyPanel(s, id)
    await suspendPanel(s, id)
    // webview 重载（retainContextWhenHidden 关闭）：ready → init 重发权威全文
    await s.send(id, { kind: 'ready' })
    const init = s.sent.get(id)!.at(-2)
    expect(init).toMatchObject({ kind: 'init', text: '外部全文' })
    const state = s.session.getConflictState(id)!
    expect(state.reloaded).toBe(true)
    // 冲突留存（fragments/webviewText）仍可用于复制取回
    expect(state.fragments).toContain('本')
    // 恢复：清除标记，面板回归正常
    s.session.resumePanel(id)
    const resumed = s.session.getConflictState(id)!
    expect(resumed.reloaded).toBe(false)
    expect(resumed.suspended).toBe(false)
  })

  it('未暂停面板的 reloaded 不影响常规诊断', async () => {
    const s = setup('abc')
    const id = s.attach()
    await readyPanel(s, id)
    expect(s.session.getConflictState(id)?.reloaded).toBe(false)
  })

  it('R9-S1：已暂停时重载仍恢复横幅和组合候选，由原冲突入口取回', async () => {
    const onNotice = vi.fn()
    const s = setup('a\nb', { onNotice })
    const id = s.attach()
    await readyPanel(s, id)
    await s.send(id, { kind: 'conflict.report', sessionId: id, docUri: DOC_URI,
      version: 1, revision: 1, text: 'a\nb', compositionPending: true })
    await s.send(id, { kind: 'composition.changed', sessionId: id, docUri: DOC_URI,
      revision: 2, changes: [{ offset: 3, length: 0, text: '候选' }] })
    s.doc.applyResult = false
    await s.send(id, { kind: 'edit.request', sessionId: id, docUri: DOC_URI,
      seq: 1, baseVersion: 1, changes: [{ offset: 0, length: 0, text: '未写入' }] })

    await s.send(id, { kind: 'ready' })
    expect(s.sent.get(id)!.slice(-2)).toMatchObject([
      { kind: 'init', text: 'a\nb' },
      { kind: 'session.suspended', reason: 'host-error' },
    ])
    expect(s.session.getConflictState(id)).toMatchObject({ suspended: true, reloaded: true,
      fragments: ['未写入'], webviewText: 'a\nb候选' })
    expect(s.session.canHibernatePanel(id)).toBe(false)
    expect(onNotice.mock.calls).toEqual([[{ type: 'conflict', sessionId: id, docUri: DOC_URI }]])
  })

  it.each(['IME 快照', '仅 fragments'] as const)(
    'R11-S2：宿主暂停并重载后，新启动报告不能覆盖旧启动的%s', async (input) => {
      const source = '正文\n'
      const hasSnapshot = input === 'IME 快照'
      const notices: SessionNotice[] = []
      const s = setup(source, { onNotice: (notice) => notices.push(notice) })
      const report = { kind: 'conflict.report', sessionId: s.attach(), docUri: DOC_URI, version: 1 } as const
      const id = report.sessionId
      await readyPanel(s, id)
      if (hasSnapshot) {
        await s.send(id, { ...report, revision: 8, text: source, compositionPending: true })
        await s.send(id, { kind: 'composition.changed', sessionId: id, docUri: DOC_URI,
          revision: 9, changes: [{ offset: source.length, length: 0, text: 'IMEx' }] })
      }
      s.doc.applyResult = false
      await s.send(id, { kind: 'edit.request', sessionId: id, docUri: DOC_URI, seq: 1, baseVersion: 1,
        changes: [{ offset: 0, length: 0, text: hasSnapshot ? '写回失败' : 'IMEx' }] })
      const preserved = hasSnapshot ? source + 'IMEx' : 'IMEx'
      expect(s.session.getConflictState(id)).toMatchObject({ suspended: true, reloaded: false,
        webviewText: hasSnapshot ? preserved : undefined, fragments: [hasSnapshot ? '写回失败' : 'IMEx'] })

      await s.send(id, { kind: 'ready' })
      expect(s.sent.get(id)?.slice(-2)).toMatchObject([{ kind: 'init', text: source }, { kind: 'session.suspended' }])
      expect.soft(s.session.getConflictState(id)).toMatchObject({ suspended: true, reloaded: true,
        webviewText: preserved, webviewVersion: undefined })

      await s.send(id, { ...report, revision: 3, text: source + 'B' })
      const combined = [preserved, source + 'B'].join('\n\n')
      expect.soft(s.session.getConflictState(id)).toMatchObject({ webviewText: combined, webviewVersion: 1 })
      for (const revision of [3, 2]) {
        await s.send(id, { ...report, version: 0, revision, text: '迟到的新启动快照' })
        expect.soft(s.session.getConflictState(id)).toMatchObject({ webviewText: combined, webviewVersion: 1 })
      }
      expect(s.session.canHibernatePanel(id)).toBe(false)

      s.session.detachPanel(id)
      expect(notices).toEqual([
        { type: 'conflict', sessionId: id, docUri: DOC_URI },
        { type: 'panel-closed-with-input', sessionId: id, docUri: DOC_URI,
          fragments: [hasSnapshot ? '写回失败' : 'IMEx'], webviewText: combined },
      ])
    },
  )

  it.each(['关闭', '恢复'] as const)('R12-Spec-2：多代重载保留两代输入直至%s，未改的组合不混入旧稿', async (action) => {
    const source = '正文\n'
    const onNotice = vi.fn()
    const s = setup('正文\r\n', { onNotice })
    const id = s.attach()
    const report = (revision: number, text: string, compositionPending?: boolean) => s.send(id, {
      kind: 'conflict.report', sessionId: id, docUri: DOC_URI, version: 1, revision, text, compositionPending,
    })
    await readyPanel(s, id)
    await report(8, source, true)
    await s.send(id, { kind: 'composition.changed', sessionId: id, docUri: DOC_URI,
      revision: 9, changes: [{ offset: source.length, length: 0, text: 'IMEx' }] })
    s.doc.applyResult = false
    await s.send(id, { kind: 'edit.request', sessionId: id, docUri: DOC_URI, seq: 1, baseVersion: 1,
      changes: [{ offset: 0, length: 0, text: '写回失败' }] })

    await s.send(id, { kind: 'ready' })
    await report(1, 'B' + source)
    await s.send(id, { kind: 'ready' })
    const combined = [source + 'IMEx', 'B' + source].join('\n\n')
    expect.soft(s.session.getConflictState(id)).toMatchObject({ suspended: true, reloaded: true,
      webviewText: combined, webviewVersion: undefined })

    await report(1, 'B' + source) // 内容与已退役的一代相同，不重复拼接。
    expect.soft(s.session.getConflictState(id)?.webviewText).toBe(combined)
    await report(2, source, true)
    await report(3, source, false)
    expect.soft(s.session.getConflictState(id)?.webviewText).toBe(combined)
    await s.send(id, { kind: 'ready' })
    expect.soft(s.session.getConflictState(id)?.webviewText).toBe(combined)

    if (action === '关闭') {
      s.session.detachPanel(id)
      expect(onNotice).toHaveBeenLastCalledWith({ type: 'panel-closed-with-input', sessionId: id, docUri: DOC_URI,
        fragments: ['写回失败'], webviewText: combined })
    } else {
      expect(s.session.resumePanel(id)).toBe(true)
      expect(s.session.getConflictState(id)).toEqual({ suspended: false, reloaded: false, fragments: [],
        webviewText: undefined, webviewVersion: undefined })
      s.session.detachPanel(id)
      expect(onNotice).toHaveBeenCalledExactlyOnceWith({ type: 'conflict', sessionId: id, docUri: DOC_URI })
    }
  })

  it.each(['不再编辑', '再输入 C'] as const)('R13-Spec-3：暂停期间外改不将旧基线混入草稿（取消组合后%s）', async (action) => {
    const v1 = '正文\n'
    const onNotice = vi.fn()
    const s = setup('正文\r\n', { onNotice })
    s.doc.eol = 2
    const id = s.attach()
    const report = (revision: number, text: string, compositionPending?: boolean) => s.send(id, {
      kind: 'conflict.report', sessionId: id, docUri: DOC_URI, version: 1, revision, text, compositionPending,
    })
    await readyPanel(s, id)
    await report(8, v1, true)
    await s.send(id, { kind: 'composition.changed', sessionId: id, docUri: DOC_URI,
      revision: 9, changes: [{ offset: v1.length, length: 0, text: 'IMEx' }] })
    s.doc.applyResult = false
    await s.send(id, { kind: 'edit.request', sessionId: id, docUri: DOC_URI,
      seq: 1, baseVersion: 1, changes: [{ offset: 0, length: 0, text: '写回失败' }] })
    await s.send(id, { kind: 'ready' })
    await report(1, 'B' + v1)
    await s.send(id, { kind: 'ready' })
    expect(s.sent.get(id)?.slice(-2)).toMatchObject([
      { kind: 'init', version: 1, text: v1 }, { kind: 'session.suspended' },
    ])

    await report(1, v1, true)
    const peer = s.attach()
    await readyPanel(s, peer)
    s.doc.applyResult = true
    await s.send(peer, { kind: 'edit.request', sessionId: peer, docUri: DOC_URI,
      seq: 1, baseVersion: 1, changes: [{ offset: 0, length: 2, text: '外改' }] })
    expect(s.doc.version).toBe(2)
    expect(s.doc.getText()).toBe('外改\r\n')
    expect(s.sent.get(id)).toContainEqual(expect.objectContaining({ kind: 'doc.changed', version: 2 }))
    // 暂停页收到增量但不应用，取消空白格时仍回报第 3 代装载的 v1。
    await report(2, v1, false)
    const combined = [v1 + 'IMEx', 'B' + v1].join('\n\n')
    expect.soft(s.session.getConflictState(id)).toMatchObject({ suspended: true, webviewText: combined })
    const edited = action === '再输入 C'
    if (edited) await report(3, v1 + 'C')
    const expected = edited ? combined + '\n\n' + v1 + 'C' : combined
    await s.send(id, { kind: 'ready' })
    expect(s.sent.get(id)?.slice(-2)).toMatchObject([
      { kind: 'init', version: 2, text: '外改\n' }, { kind: 'session.suspended' },
    ])
    expect.soft(s.session.getConflictState(id)).toMatchObject({ suspended: true, webviewText: expected })
    s.session.detachPanel(id)
    expect(onNotice).toHaveBeenLastCalledWith({ type: 'panel-closed-with-input', sessionId: id, docUri: DOC_URI,
      fragments: ['写回失败'], webviewText: expected })
  })

  it.each([
    ['外部增量', '回改 v1'],
    ['外部增量', '取消未改的空白格'],
    ['本页确认', '回改 v1'],
  ] as const)('R14-Spec-2：应用 v2 的%s后暂停，%s按暂停前的正文基线取回', async (syncBy, draft) => {
    const v1 = '起点\n正文', v2 = '外部起点\n重写', v3 = '第三版\n存档'
    const onNotice = vi.fn()
    const s = setup('起点\r\n正文', { onNotice })
    s.doc.eol = 2
    const id = s.attach()
    const edit = (seq: number, baseVersion: number, changes: SerChange[]) => s.send(id, {
      kind: 'edit.request', sessionId: id, docUri: DOC_URI, seq, baseVersion, changes,
    })
    const report = (version: number, revision: number, text: string, compositionPending?: boolean) => s.send(id, {
      kind: 'conflict.report', sessionId: id, docUri: DOC_URI, version, revision, text, compositionPending,
    })
    expect(await readyPanel(s, id)).toMatchObject({ version: 1, text: v1 })
    const out = s.sent.get(id)!
    const toV2 = [{ offset: 3, length: 2, text: '重写' }, { offset: 0, length: 0, text: '外部' }]
    if (syncBy === '外部增量') {
      await s.doc.applyChanges([{ ...toV2[0]!, offset: 4 }, toV2[1]!])
      expect(out.at(-1)).toMatchObject({ kind: 'doc.changed', version: 2, changes: toV2 })
    } else {
      await edit(1, 1, toV2)
      expect(out.at(-1)).toMatchObject({ kind: 'edit.ack', version: 2, ok: true })
    }
    expect(s.doc.getText()).toBe('外部起点\r\n重写')

    s.doc.applyResult = false
    await edit(2, 2, [{ offset: v2.length, length: 0, text: '写回失败' }])
    expect(out.at(-1)).toMatchObject({ kind: 'edit.ack', ok: false, reason: 'error', version: 2 })
    expect(s.session.getConflictState(id)?.suspended).toBe(true)
    s.doc.applyResult = true
    await s.doc.applyChanges([{ offset: 0, length: s.doc.getText().length, text: '第三版\r\n存档' }])
    expect(out.at(-1)).toMatchObject({ kind: 'doc.changed', version: 3 })

    // 暂停页未应用 v3。回到 v1 是新草稿，而空白格取消后回到 v2 不是。
    const revised = draft === '回改 v1'
    await report(2, 1, v2, true)
    await report(2, 2, revised ? v1 : v2, false)
    await s.send(id, { kind: 'ready' })
    expect(out.slice(-2)).toMatchObject([{ kind: 'init', version: 3, text: v3 }, { kind: 'session.suspended' }])
    expect.soft(s.session.getConflictState(id)).toMatchObject({ suspended: true, reloaded: true,
      webviewText: revised ? v1 : undefined })
    await report(3, 1, v3 + 'B')
    const expected = revised ? v1 + '\n\n' + v3 + 'B' : v3 + 'B'
    expect.soft(s.session.getConflictState(id)?.webviewText).toBe(expected)
    if (syncBy === '本页确认') {
      // 取回旧草稿后，显式恢复同一面板，新的 B 可以正常写入权威文档。
      expect(s.session.resumePanel(id)).toBe(true)
      await edit(3, 3, [{ offset: v3.length, length: 0, text: 'B' }])
      expect(out.at(-1)).toMatchObject({ kind: 'edit.ack', seq: 3, ok: true, version: 4 })
      expect(s.doc.getText()).toBe('第三版\r\n存档B')
      return
    }
    s.session.detachPanel(id)
    expect(onNotice).toHaveBeenLastCalledWith({ type: 'panel-closed-with-input', sessionId: id, docUri: DOC_URI,
      fragments: ['写回失败'], webviewText: expected })
  })
})

describe('sync.request（webview 发起的全文重同步）', () => {
  it('回复 doc.resync：附当前版本与 LF 化全文', async () => {
    const s = setup('# 标题\r\n正文')
    const id = s.attach()
    await readyPanel(s, id)
    s.doc.content = '# 标题\r\n外部改写'
    s.doc.ver++
    s.session.handleDocChanged([{ offset: 4, length: 2, text: '外部改写' }], 2)
    await s.send(id, { kind: 'sync.request' })
    const resync = s.sent.get(id)!.at(-1)
    expect(resync).toMatchObject({ kind: 'doc.resync', version: 2, text: '# 标题\n外部改写' })
  })

  it('R14-Spec-2：全文已包含暂存增量，迟到的同版本广播不重复推进基线', async () => {
    const s = setup('abc')
    const slow = s.attach(), id = s.attach()
    await readyPanel(s, slow)
    await readyPanel(s, id)
    let failWrite!: () => void
    const heldWrite = new Promise<boolean>((resolve) => { failWrite = () => resolve(false) })
    const apply = vi.spyOn(s.doc, 'applyChanges').mockReturnValueOnce(heldWrite)
    const edit = (sessionId: string, seq: number, baseVersion: number) => s.send(sessionId, {
      kind: 'edit.request', sessionId, docUri: DOC_URI, seq, baseVersion,
      changes: [{ offset: 0, length: 0, text: '写回失败' }],
    })
    const pending = edit(slow, 1, 1)
    try {
      await Promise.resolve()
      expect(apply).toHaveBeenCalledTimes(1)
      await s.doc.applyChanges([{ offset: 3, length: 0, text: 'Z' }])
      expect(s.sent.get(id)).not.toContainEqual(expect.objectContaining({ kind: 'doc.changed' }))
      await s.send(id, { kind: 'sync.request' })
      expect(s.sent.get(id)?.at(-1)).toMatchObject({ kind: 'doc.resync', version: 2, text: 'abcZ' })
    } finally { failWrite(); await pending }
    expect(s.sent.get(id)?.at(-1)).toMatchObject({ kind: 'doc.changed', version: 2 })

    s.doc.applyResult = false
    await edit(id, 1, 2)
    await s.send(id, { kind: 'conflict.report', sessionId: id, docUri: DOC_URI, version: 2, revision: 1, text: 'abcZ' })
    await s.send(id, { kind: 'ready' })
    expect(s.session.getConflictState(id)).toMatchObject({ suspended: true, webviewText: undefined })
  })

  it('未 ready 面板的 sync.request 被忽略', async () => {
    const s = setup('abc')
    const id = s.attach()
    await s.session.handleWebviewMessage({ kind: 'sync.request' }, id)
    expect(s.sent.get(id)!.length).toBe(0)
  })

  it('P2-12：暂停面板的 sync.request 走恢复语义（清暂停与快照 + doc.resync）', async () => {
    // 「放弃当前版本」与「对比并解决成功转交」共用出站 sync.request：宿主侧
    // 须解除暂停（旧队列不重放）并以权威全文重置——不能只发 doc.resync 而
    // 留下 suspended（后续输入将全部落入冲突快照黑洞）
    const s = setup('草稿')
    const id = s.attach()
    await readyPanel(s, id)
    // 外部覆盖原文区间，使基于旧版本的请求不可安全重定位 → 冲突暂停
    s.doc.content = '外部全文'
    s.doc.ver++
    s.session.handleDocChanged([{ offset: 0, length: 2, text: '外部全文' }], s.doc.ver)
    await s.send(id, {
      kind: 'edit.request', sessionId: id, docUri: DOC_URI, seq: 1, baseVersion: 1,
      changes: [{ offset: 0, length: 1, text: '本' }],
    })
    expect(s.session.getConflictState(id)?.suspended).toBe(true)
    expect(s.session.getConflictState(id)?.fragments).toContain('本')
    await s.send(id, { kind: 'sync.request' })
    const state = s.session.getConflictState(id)!
    expect(state.suspended).toBe(false)
    expect(state.fragments).toEqual([])
    expect(state.webviewText).toBeUndefined()
    expect(s.sent.get(id)!.at(-1)).toMatchObject({ kind: 'doc.resync', text: '外部全文' })
  })

  it('P2-12：暂停面板 sync.request 恢复后，新 edit.request 正常写回（旧输入不重放）', async () => {
    const s = setup('草稿')
    const id = s.attach()
    await readyPanel(s, id)
    s.doc.content = '外部全文'
    s.doc.ver++
    s.session.handleDocChanged([{ offset: 0, length: 2, text: '外部全文' }], s.doc.ver)
    await s.send(id, {
      kind: 'edit.request', sessionId: id, docUri: DOC_URI, seq: 1, baseVersion: 1,
      changes: [{ offset: 0, length: 1, text: '本' }],
    })
    expect(s.session.getConflictState(id)?.suspended).toBe(true)
    await s.send(id, { kind: 'sync.request' })
    const versionAfterResume = s.doc.version
    // 恢复后的新输入（webview 已被 resync 重置为权威全文，baseVersion 对齐）
    await s.send(id, {
      kind: 'edit.request', sessionId: id, docUri: DOC_URI, seq: 2, baseVersion: versionAfterResume,
      changes: [{ offset: 4, length: 0, text: '！' }],
    })
    expect(s.doc.content).toBe('外部全文！')
    const ack = s.sent.get(id)!.at(-1)
    expect(ack).toMatchObject({ kind: 'edit.ack', seq: 2, ok: true })
    expect(s.session.getConflictState(id)?.suspended).toBe(false)
  })
})

describe('perf.report 缓存（#5 性能测量通道）', () => {
  const report: Extract<WebviewToHost, { kind: 'perf.report' }> = {
    kind: 'perf.report',
    firstInputSettledEpochMs: 1760000000000,
    typingRounds: 2,
    scrollRounds: 1,
    docLines: 10,
    baseline: { renderedLines: 5, contentDomCount: 40, headingLineCount: 1, inviewHeadingCount: 1 },
    afterTyping: { renderedLines: 5, contentDomCount: 41, headingLineCount: 1, inviewHeadingCount: 1 },
    afterScroll: { renderedLines: 5, contentDomCount: 40, headingLineCount: 1, inviewHeadingCount: 1 },
    inputDelayMs: { samples: [4, 6], avgMs: 5, maxMs: 6 },
    longTasks: null,
    headingStats: { totalUpdates: 3, lastUpdateScannedLines: 1, fullBuildLines: 10 },
  }

  it('缓存最近一次 perf.report 并可按面板读取', async () => {
    const s = setup()
    const id = s.attach()
    await readyPanel(s, id)
    expect(s.session.getLastPerfReport(id)).toBeUndefined()
    await s.send(id, report)
    expect(s.session.getLastPerfReport(id)?.docLines).toBe(10)
  })

  it('结构非法的 perf.report 被整体丢弃', async () => {
    const s = setup()
    const id = s.attach()
    await readyPanel(s, id)
    await s.send(id, { ...report, baseline: null } as unknown as WebviewToHost)
    expect(s.session.getLastPerfReport(id)).toBeUndefined()
  })
})

describe('P3 修复批：B-4 / B-6 / C-6', () => {
  async function suspendById(
    s: ReturnType<typeof setup>,
    id: string,
  ): Promise<void> {
    s.doc.content = '外部全文'
    s.doc.ver++
    s.session.handleDocChanged([{ offset: 0, length: 2, text: '外部全文' }], s.doc.ver)
    await s.send(id, {
      kind: 'edit.request', sessionId: id, docUri: DOC_URI, seq: 1, baseVersion: 1,
      changes: [{ offset: 0, length: 1, text: '本' }],
    })
    expect(s.session.getConflictState(id)?.suspended).toBe(true)
  }

  it('B-4：暂停面板的 history.request 被忽略（与 edit.request 一致）', async () => {
    const s = setup('abc')
    const id = s.attach()
    await readyPanel(s, id)
    await suspendById(s, id)
    await s.send(id, { kind: 'history.request', op: 'undo' })
    expect(s.doc.undoCalls).toBe(0)
  })

  it('B-6：CRLF 文档在途 pending（宿主系）留存片段以 LF 形态入库', async () => {
    const notices: SessionNotice[] = []
    const s = setup('# 标题\r\n正文内容\r\n第三行', { onNotice: (n) => notices.push(n) })
    const id = s.attach()
    await readyPanel(s, id)
    const gate = s.doc.holdNextApply() // applyEdit 挂起：pending 处于在途窗口
    void s.send(id, {
      kind: 'edit.request', sessionId: id, docUri: DOC_URI, seq: 1, baseVersion: 1,
      changes: [{ offset: 4, length: 0, text: '第一\n二' }],
    })
    await new Promise((r) => setTimeout(r, 0)) // seq1 已 push pending（宿主系 CRLF 文本）并挂起
    s.session.detachPanel(id) // 关闭面板：未确认输入必须留存通知
    const notice = notices.find((n) => n.type === 'panel-closed-with-input')
    expect(notice).toBeDefined()
    if (notice?.type === 'panel-closed-with-input') {
      // 片段统一 LF 形态（可读、与 webview 输入一致），不得混入 \r\n
      expect(notice.fragments).toEqual(['第一\n二'])
    }
    gate.release()
  })

  it('C-6：docUri 不匹配的 conflict.report 被忽略', async () => {
    const s = setup('abc')
    const id = s.attach()
    await readyPanel(s, id)
    await s.send(id, {
      kind: 'conflict.report', sessionId: id, docUri: 'file:///other.md', version: 1, revision: 1, text: '他人快照',
    })
    expect(s.session.getConflictState(id)?.webviewText).toBeUndefined()
  })

  it('C-6：docUri 不匹配的 conflict.action 被忽略', async () => {
    const s = setup('abc')
    const id = s.attach()
    await readyPanel(s, id)
    await suspendById(s, id)
    const before = s.session.getConflictState(id)
    expect(before?.suspended).toBe(true)
    await s.send(id, {
      kind: 'conflict.action', sessionId: id, docUri: 'file:///other.md', action: 'resume',
    })
    // 非本文档的恢复请求不得解除暂停
    expect(s.session.getConflictState(id)?.suspended).toBe(true)
  })
})

// ---- 工单 #10：链接跳转与图片解析的会话路由 ----

async function ready10(s: ReturnType<typeof setup>, id: string): Promise<void> {
  await s.send(id, { kind: 'ready' })
}

describe('#10 link.activate：会话校验后交面板端口执行', () => {
  it('ready 面板的合法意图路由到 openLink（携带原始 href 与源位置）', async () => {
    const s = setup()
    const opened: Array<{ href: string; srcStart: number; srcEnd: number }> = []
    const id = s.session.attachPanel({
      send: () => undefined,
      openLink: (intent) => opened.push(intent),
    })
    await ready10(s, id)
    await s.send(id, {
      kind: 'link.activate', sessionId: id, docUri: DOC_URI,
      href: './目标 文档.md', srcStart: 10, srcEnd: 30,
    })
    expect(opened).toEqual([{ href: './目标 文档.md', srcStart: 10, srcEnd: 30 }])
  })

  it('docUri 不匹配或未 ready 的意图被丢弃，不触达 openLink', async () => {
    const s = setup()
    const opened: unknown[] = []
    const id = s.session.attachPanel({
      send: () => undefined,
      openLink: (intent) => opened.push(intent),
    })
    // 未 ready：丢弃
    await s.session.handleWebviewMessage(
      { kind: 'link.activate', sessionId: id, docUri: DOC_URI, href: './a.md', srcStart: 0, srcEnd: 1 },
      id,
    )
    expect(opened).toEqual([])
    await ready10(s, id)
    // docUri 不匹配：丢弃
    await s.send(id, {
      kind: 'link.activate', sessionId: id, docUri: 'file:///other.md', href: './a.md', srcStart: 0, srcEnd: 1,
    })
    expect(opened).toEqual([])
    // 合法：触达
    await s.send(id, { kind: 'link.activate', sessionId: id, docUri: DOC_URI, href: './a.md', srcStart: 0, srcEnd: 1 })
    expect(opened.length).toBe(1)
  })

  it('暂停（冲突）面板的链接意图仍被放行：跳转是只读交互，不受写回暂停影响', async () => {
    const s = setup('abc')
    const opened: unknown[] = []
    const id = s.session.attachPanel({
      send: () => undefined,
      openLink: (intent) => opened.push(intent),
    })
    await ready10(s, id)
    // 触发暂停：不可安全应用的过期请求
    s.doc.content = '外部改写'
    s.doc.ver++
    s.session.handleDocChanged([{ offset: 0, length: 3, text: '外部改写' }], 2)
    await s.send(id, {
      kind: 'edit.request', sessionId: id, docUri: DOC_URI,
      seq: 1, baseVersion: 1, changes: [{ offset: 0, length: 2, text: '未确认' }],
    })
    expect(s.session.getConflictState(id)?.suspended).toBe(true)
    await s.send(id, {
      kind: 'link.activate', sessionId: id, docUri: DOC_URI, href: 'https://example.com', srcStart: 0, srcEnd: 5,
    })
    expect(opened.length).toBe(1)
  })
})

describe('#10 image.request：会话解析、去重与结果回发', () => {
  it('#794 读取越界图不进裸 src 缓存，HTML、旧消息与刷新不能借本次访问', async () => {
    const s = setup()
    const out: HostToWebview[] = []
    const access = vi.fn<NonNullable<PanelPort['resolveImageAccess']>>(({ action }) =>
      Promise.resolve(action === 'request'
        ? { ok: true, src: 'data:once', access: { kind: 'once', source: 'A', target: 'p' } }
        : { ok: false, reason: 'outside-workspace', access: { kind: 'required', source: 'A', target: 'p' } }))
    const id = s.session.attachPanel({ send: m => out.push(m), resolveImageAccess: access,
      resolveImage: async () => ({ ok: false, reason: 'outside-workspace' }) })
    await ready10(s, id)
    const request = { kind: 'image.request', sessionId: id, docUri: DOC_URI, reqId: 1, src: '../a.png' } as const
    await s.send(id, { ...request, access: 'request' })
    expect(out.at(-1)).toMatchObject({ kind: 'image.result', ok: true, src: 'data:once', access: { kind: 'once' } })
    await s.send(id, { ...request, reqId: 2, access: 'check' })
    expect(out.at(-1)).toMatchObject({ ok: false, access: { kind: 'required' } })
    await s.send(id, { ...request, reqId: 3 })
    expect(out.at(-1)).toMatchObject({ ok: false })
    await s.send(id, { kind: 'htmlResource.request', sessionId: id, docUri: DOC_URI, reqId: 4, url: request.src })
    expect(out.at(-1)).toMatchObject({ kind: 'htmlResource.result', ok: false })
    expect(access).toHaveBeenCalledTimes(2)
  })
  function imageSetup(resolve: (src: string) => Promise<{ ok: true; src: string } | { ok: false; reason: 'blocked' | 'outside-workspace' | 'not-found' | 'read-error' }>) {
    const s = setup()
    const calls: string[] = []
    const out: HostToWebview[] = []
    const id = s.session.attachPanel({
      send: (m) => out.push(m),
      resolveImage: async (src) => {
        calls.push(src)
        return resolve(src)
      },
    })
    return { s, calls, out, id }
  }

  it('请求经 resolveImage 解析并以 image.result 回发（reqId 对应）', async () => {
    const t = imageSetup(async () => ({ ok: true, src: 'vscode-webview://res/a.png' }))
    await ready10(t.s, t.id)
    await t.s.send(t.id, { kind: 'image.request', sessionId: t.id, docUri: DOC_URI, reqId: 7, src: './a.png' })
    expect(t.calls).toEqual(['./a.png'])
    expect(t.out.filter((m) => m.kind === 'image.result')).toEqual([
      { kind: 'image.result', reqId: 7, ok: true, src: 'vscode-webview://res/a.png' },
    ])
  })

  it('并发同 src 去重为单次解析；成功结果缓存：后续请求不再触达解析器', async () => {
    const t = imageSetup(async () => ({ ok: true, src: 'vscode-webview://res/a.png' }))
    await ready10(t.s, t.id)
    await t.s.send(t.id, { kind: 'image.request', sessionId: t.id, docUri: DOC_URI, reqId: 1, src: './a.png' })
    await t.s.send(t.id, { kind: 'image.request', sessionId: t.id, docUri: DOC_URI, reqId: 2, src: './a.png' })
    expect(t.calls.length).toBe(1)
    expect(t.out.filter((m) => m.kind === 'image.result').length).toBe(2)
    // 缓存命中：第三次请求（如滚动回视口）直接回发缓存结果
    await t.s.send(t.id, { kind: 'image.request', sessionId: t.id, docUri: DOC_URI, reqId: 3, src: './a.png' })
    expect(t.calls.length).toBe(1)
    expect(t.out.filter((m) => m.kind === 'image.result').length).toBe(3)
  })

  it('失败结果不缓存：重试（新请求）重新触达解析器', async () => {
    let fail = true
    const t = imageSetup(async () =>
      fail ? { ok: false as const, reason: 'not-found' as const } : { ok: true as const, src: 'res://x' },
    )
    await ready10(t.s, t.id)
    await t.s.send(t.id, { kind: 'image.request', sessionId: t.id, docUri: DOC_URI, reqId: 1, src: './miss.png' })
    fail = false
    await t.s.send(t.id, { kind: 'image.request', sessionId: t.id, docUri: DOC_URI, reqId: 2, src: './miss.png' })
    expect(t.calls.length).toBe(2)
    const results = t.out.filter((m) => m.kind === 'image.result')
    expect((results[0] as { ok: boolean }).ok).toBe(false)
    expect((results[1] as { ok: boolean }).ok).toBe(true)
  })

  it('未注入解析器的面板与未 ready 面板的请求不解析；前者回发 read-error', async () => {
    const s = setup()
    const out: HostToWebview[] = []
    const id = s.session.attachPanel({ send: (m) => out.push(m) })
    // 未 ready：丢弃
    await s.session.handleWebviewMessage(
      { kind: 'image.request', sessionId: id, docUri: DOC_URI, reqId: 1, src: './a.png' },
      id,
    )
    expect(out.filter((m) => m.kind === 'image.result').length).toBe(0)
    await ready10(s, id)
    await s.send(id, { kind: 'image.request', sessionId: id, docUri: DOC_URI, reqId: 2, src: './a.png' })
    const results = out.filter((m) => m.kind === 'image.result')
    expect(results.length).toBe(1)
    expect((results[0] as { ok: boolean; reason?: string }).ok).toBe(false)
    expect((results[0] as { reason?: string }).reason).toBe('read-error')
  })
})

// ---- 工单 #201：图片缓存失效通道与周期核验路由 ----

describe('#201 图片失效通道：缓存删除与全面板广播', () => {
  const req = (id: string, reqId: number, src: string): WebviewToHost =>
    ({ kind: 'image.request', sessionId: id, docUri: DOC_URI, reqId, src }) as WebviewToHost

  it.each(['image', 'html'] as const)('R07 %s 资源与主文档使用相同图源时，两目标都保留失效登记', async (resource) => {
    const s = setup()
    const out: HostToWebview[] = []
    const calls: string[] = []
    const bPath = 'D:/notes/sub/b.md'
    const id = s.session.attachPanel({
      send: (message) => out.push(message),
      resolveImage: async (_src, source) => {
        const fsPath = source ? 'D:/notes/sub/img.png' : 'D:/notes/img.png'
        calls.push(fsPath)
        return { ok: true, src: `res://${calls.length}`, fsPath }
      },
      readHoverTarget: (_payload, report) => report(mdReadOutcome(bPath, 'sub/b.md', '# B\n')),
    })
    await ready10(s, id)
    await s.send(id, req(id, 1, './img.png'))
    await s.send(id, { kind: 'hover.request', sessionId: id, docUri: DOC_URI,
      reqId: 2, instanceId: 'hover-b', sourceStart: 0, sourceEnd: 3, target: 'sub/b' })
    const identity = { sessionId: id, docUri: DOC_URI, reqId: 3, sourceDocUri: bPath }
    await s.send(id, resource === 'image'
      ? { ...identity, kind: 'image.request', src: './img.png' }
      : { ...identity, kind: 'htmlResource.request', url: './img.png' })
    out.length = 0
    s.session.invalidateImagesByFsPath('D:/notes/img.png')
    expect(out).toEqual([{ kind: 'image.invalidate', srcs: ['./img.png'] }])
    await s.send(id, req(id, 4, './img.png'))
    expect(calls).toEqual(['D:/notes/img.png', 'D:/notes/sub/img.png', 'D:/notes/img.png'])
    out.length = 0
    s.session.invalidateImagesByFsPath('D:/notes/sub/img.png')
    expect(out).toEqual([{ kind: 'image.invalidate', srcs: ['./img.png'] }])
  })

  it('成功解析登记目标映射：invalidateImagesByFsPath 删缓存并广播全部面板', async () => {
    const s = setup()
    const calls: string[] = []
    const panelA: HostToWebview[] = []
    const panelB: HostToWebview[] = []
    const mk = (out: HostToWebview[]) =>
      s.session.attachPanel({
        send: (m) => out.push(m),
        resolveImage: async (src) => {
          calls.push(src)
          return { ok: true, src: `res://${src}?v=1`, fsPath: 'D:/notes/img/a.png' }
        },
      })
    const idA = mk(panelA)
    const idB = mk(panelB)
    await ready10(s, idA)
    await ready10(s, idB)
    await s.send(idA, req(idA, 1, './a.png'))
    expect(calls.length).toBe(1)
    // 缓存命中：面板 B 同 src 请求不再触达解析器
    await s.send(idB, req(idB, 2, './a.png'))
    expect(calls.length).toBe(1)
    // 失效（路径写法与登记不同——按归一目标匹配）
    s.session.invalidateImagesByFsPath('d:\\notes\\IMG\\a.png')
    expect(panelA.filter((m) => m.kind === 'image.invalidate')).toEqual([
      { kind: 'image.invalidate', srcs: ['./a.png'] },
    ])
    expect(panelB.filter((m) => m.kind === 'image.invalidate')).toEqual([
      { kind: 'image.invalidate', srcs: ['./a.png'] },
    ])
    // 失效后重新请求触达解析器（缓存已删）
    await s.send(idA, req(idA, 3, './a.png'))
    expect(calls.length).toBe(2)
  })

  it('失效只命中同目标文件：其他 src 的缓存不受影响', async () => {
    const s = setup()
    const calls: string[] = []
    const out: HostToWebview[] = []
    const id = s.session.attachPanel({
      send: (m) => out.push(m),
      resolveImage: async (src) => {
        calls.push(src)
        return {
          ok: true,
          src: `res://${src}`,
          fsPath: src === './a.png' ? 'D:/notes/a.png' : 'D:/notes/b.png',
        }
      },
    })
    await ready10(s, id)
    await s.send(id, req(id, 1, './a.png'))
    await s.send(id, req(id, 2, './b.png'))
    expect(calls.length).toBe(2)
    s.session.invalidateImagesByFsPath('D:/notes/a.png')
    // b.png 未失效：再次请求命中缓存
    await s.send(id, req(id, 3, './b.png'))
    expect(calls.length).toBe(2)
    expect(out.filter((m) => m.kind === 'image.invalidate')).toEqual([
      { kind: 'image.invalidate', srcs: ['./a.png'] },
    ])
  })

  it('在途请求跨失效窗口完成：结果照发但不再写入缓存（迟到结果不复活旧解析）', async () => {
    const s = setup()
    const calls: string[] = []
    const out: HostToWebview[] = []
    let release: (() => void) | undefined
    let hold = true
    const id = s.session.attachPanel({
      send: (m) => out.push(m),
      resolveImage: (src) => {
        calls.push(src)
        if (!hold) {
          return Promise.resolve({ ok: true as const, src: 'res://new?v=2', fsPath: 'D:/notes/a.png' })
        }
        return new Promise((resolvePromise) => {
          release = () => resolvePromise({ ok: true as const, src: 'res://old?v=1', fsPath: 'D:/notes/a.png' })
        })
      },
    })
    await ready10(s, id)
    const pending = s.send(id, req(id, 1, './a.png'))
    // 解析在途时目标文件变更：失效先到达（在途登记未发生——反查为空，
    // 失效时钟仍推进）
    s.session.invalidateImagesByFsPath('D:/notes/a.png')
    hold = false
    release!()
    await pending
    // 在途结果仍回发给请求面板（webview 侧代次守卫按 reqId 丢弃），
    // 完成时按失效时钟检出覆盖：不写缓存并补发失效广播
    expect(out.filter((m) => m.kind === 'image.result').length).toBe(1)
    expect(out.filter((m) => m.kind === 'image.invalidate')).toEqual([
      { kind: 'image.invalidate', srcs: ['./a.png'] },
    ])
    // 补失效后缓存未写入：下一次请求重新触达解析器
    await s.send(id, req(id, 2, './a.png'))
    expect(calls.length).toBe(2)
  })

  it('fsPath 未随解析结果提供时（旧注入形态）：失效不产生假阳性广播', async () => {
    const s = setup()
    const out: HostToWebview[] = []
    const id = s.session.attachPanel({
      send: (m) => out.push(m),
      resolveImage: async () => ({ ok: true, src: 'res://a' }),
    })
    await ready10(s, id)
    await s.send(id, req(id, 1, './a.png'))
    // 无 fsPath 登记：按归一 fsPath 找不到 → 不广播
    s.session.invalidateImagesByFsPath('D:/notes/a.png')
    expect(out.filter((m) => m.kind === 'image.invalidate').length).toBe(0)
  })
})

describe('#201 周期核验路由（image.verify）：端口透传与串行合并', () => {
  it('会话守卫：未 ready 的 verify 丢弃，不触达端口', async () => {
    const seen: number[] = []
    const session = new DocumentSession(new FakeDoc('# t'), {
      docUri: DOC_URI,
      verifyImages: async (items) => {
        seen.push(items.length)
      },
    })
    const out: HostToWebview[] = []
    const id = session.attachPanel({ send: (m) => out.push(m) })
    await session.handleWebviewMessage(
      { kind: 'image.verify', sessionId: id, docUri: DOC_URI, items: [{ src: './a.png', state: 'loaded' }] },
      id,
    )
    expect(seen).toEqual([])
  })

  it('ready 面板的 verify 经注入端口透传（决策与失效由 provider 协调器执行）', async () => {
    const seen: Array<Array<{ src: string; state: string; reason?: string }>> = []
    const doc = new FakeDoc('# t')
    const session = new DocumentSession(doc, {
      docUri: DOC_URI,
      verifyImages: async (items) => {
        seen.push(items.map((i) => ({ src: i.src, state: i.state, reason: i.reason })))
      },
    })
    const out: HostToWebview[] = []
    const id = session.attachPanel({ send: (m) => out.push(m) })
    await session.handleWebviewMessage({ kind: 'ready' }, id)
    await session.handleWebviewMessage(
      { kind: 'image.verify', sessionId: id, docUri: DOC_URI, items: [{ src: './a.png', state: 'loaded' }] },
      id,
    )
    expect(seen).toEqual([[{ src: './a.png', state: 'loaded', reason: undefined }]])
  })

  it('docUri 不匹配的 verify 丢弃', async () => {
    const seen: number[] = []
    const session = new DocumentSession(new FakeDoc('# t'), {
      docUri: DOC_URI,
      verifyImages: async (items) => {
        seen.push(items.length)
      },
    })
    const out: HostToWebview[] = []
    const id = session.attachPanel({ send: (m) => out.push(m) })
    await session.handleWebviewMessage({ kind: 'ready' }, id)
    await session.handleWebviewMessage(
      { kind: 'image.verify', sessionId: id, docUri: 'file:///other.md', items: [{ src: './a.png', state: 'loaded' }] },
      id,
    )
    expect(seen).toEqual([])
  })

  it('并发 verify 串行合并（并发有界）：第二轮等第一轮端口完成', async () => {
    const order: string[] = []
    let releaseFirst: (() => void) | undefined
    const session = new DocumentSession(new FakeDoc('# t'), {
      docUri: DOC_URI,
      verifyImages: (items) => {
        order.push(`start-${items.length}`)
        if (!releaseFirst) {
          return new Promise<void>((resolvePromise) => {
            releaseFirst = () => {
              order.push('end-1')
              resolvePromise()
            }
          })
        }
        order.push('end-2')
        return Promise.resolve()
      },
    })
    const out: HostToWebview[] = []
    const id = session.attachPanel({ send: (m) => out.push(m) })
    await session.handleWebviewMessage({ kind: 'ready' }, id)
    const first = session.handleWebviewMessage(
      { kind: 'image.verify', sessionId: id, docUri: DOC_URI, items: [{ src: './a.png', state: 'loaded' }] },
      id,
    )
    const second = session.handleWebviewMessage(
      {
        kind: 'image.verify', sessionId: id, docUri: DOC_URI,
        items: [
          { src: './a.png', state: 'loaded' },
          { src: './b.png', state: 'error', reason: 'not-found' },
        ],
      },
      id,
    )
    // 第一轮挂起时第二轮不启动（串行）：让出入队微任务后首轮端口已启动
    await Promise.resolve()
    expect(order).toEqual(['start-1'])
    releaseFirst!()
    await Promise.all([first, second])
    expect(order).toEqual(['start-1', 'end-1', 'start-2', 'end-2'])
  })
})

describe('#208 手动刷新：图片缓存失效与资源代次', () => {
  function refreshSetup() {
    const s = setup()
    const calls: string[] = []
    const out: HostToWebview[] = []
    const id = s.session.attachPanel({
      send: (m) => out.push(m),
      resolveImage: async (src) => {
        calls.push(src)
        // 每次解析产新地址：模拟刷新后宿主代次换戳的新 URI
        return { ok: true, src: `vscode-webview://res/a.png?attempt=${calls.length}` }
      },
    })
    return { s, calls, out, id }
  }

  it('初始资源代次为 0（未刷新初值：URI 不带戳的现状语义）', () => {
    const s = setup()
    expect(s.session.getImageGeneration()).toBe(0)
  })

  it('refresh.request 清空图片缓存、代次自增并回发 refresh.invalidated（reqId 配对）', async () => {
    const t = refreshSetup()
    await ready10(t.s, t.id)
    // 先解析一次使 imageCache 有存量
    await t.s.send(t.id, { kind: 'image.request', sessionId: t.id, docUri: DOC_URI, reqId: 1, src: './a.png' })
    expect(t.calls.length).toBe(1)
    await t.s.send(t.id, { kind: 'refresh.request', sessionId: t.id, docUri: DOC_URI, reqId: 5 })
    expect(t.out).toContainEqual({ kind: 'refresh.invalidated', reqId: 5, generation: 1 })
    expect(t.s.session.getImageGeneration()).toBe(1)
    // 缓存已清：同 src 再请求重新触达解析器（新地址即新代次戳的替身）
    await t.s.send(t.id, { kind: 'image.request', sessionId: t.id, docUri: DOC_URI, reqId: 2, src: './a.png' })
    expect(t.calls.length).toBe(2)
    // 再刷新：代次继续自增、reqId 各自配对
    await t.s.send(t.id, { kind: 'refresh.request', sessionId: t.id, docUri: DOC_URI, reqId: 6 })
    expect(t.out).toContainEqual({ kind: 'refresh.invalidated', reqId: 6, generation: 2 })
    expect(t.s.session.getImageGeneration()).toBe(2)
  })

  it('未 ready 或 docUri 不符的 refresh.request 静默丢弃（会话守卫与 image.request 同款）', async () => {
    const s = setup()
    const out: HostToWebview[] = []
    const id = s.session.attachPanel({ send: (m) => out.push(m) })
    // 未 ready：丢弃
    await s.send(id, { kind: 'refresh.request', sessionId: id, docUri: DOC_URI, reqId: 1 })
    expect(out.filter((m) => m.kind === 'refresh.invalidated')).toEqual([])
    expect(s.session.getImageGeneration()).toBe(0)
    await ready10(s, id)
    // docUri 不符：丢弃
    await s.send(id, { kind: 'refresh.request', sessionId: id, docUri: 'file:///other.md', reqId: 2 })
    expect(out.filter((m) => m.kind === 'refresh.invalidated')).toEqual([])
    expect(s.session.getImageGeneration()).toBe(0)
  })

  it('暂停面板的 refresh.request 同样放行（只读交互，不写文档不入撤销栈）', async () => {
    const t = refreshSetup()
    await ready10(t.s, t.id)
    // 制造冲突暂停：baseVersion 超前的请求不可安全应用
    await t.s.send(t.id, {
      kind: 'edit.request', sessionId: t.id, docUri: DOC_URI,
      seq: 1, baseVersion: 99, changes: [{ offset: 0, length: 0, text: 'x' }],
    })
    const suspendedAck = t.out.find(
      (m) => m.kind === 'edit.ack' && m.ok === false && m.reason === 'conflict',
    )
    expect(suspendedAck).toBeDefined()
    await t.s.send(t.id, { kind: 'refresh.request', sessionId: t.id, docUri: DOC_URI, reqId: 1 })
    expect(t.out).toContainEqual({ kind: 'refresh.invalidated', reqId: 1, generation: 1 })
  })

  it('在途解析回调晚于 invalidate 到达：旧代次 URI 不得写入缓存（竞态修复）', async () => {
    // 复现路径：image.request（第一代）发起 → 解析挂起 → refresh.request
    // （invalidate：清缓存 + 代次自增）→ 在途回调此刻才携旧代次 URI 完成。
    // 修复前它会写回 imageCache，刷新后的重挂请求经同 src 缓存命中旧 URI，
    // 该图本轮不换新。
    const s = setup()
    const calls: string[] = []
    const gates: Array<(src: string) => void> = []
    const out: HostToWebview[] = []
    const id = s.session.attachPanel({
      send: (m) => out.push(m),
      resolveImage: (src) => {
        calls.push(src)
        return new Promise((resolve) => {
          gates.push((resolved) => resolve({ ok: true, src: resolved }))
        })
      },
    })
    await ready10(s, id)
    // 第一代请求在途（resolver 同步触达，Promise 挂起）
    const first = s.send(id, { kind: 'image.request', sessionId: id, docUri: DOC_URI, reqId: 1, src: './a.png' })
    expect(calls).toEqual(['./a.png'])
    // 刷新在在途窗口内到达
    await s.send(id, { kind: 'refresh.request', sessionId: id, docUri: DOC_URI, reqId: 9 })
    expect(s.session.getImageGeneration()).toBe(1)
    // 在途回调此刻完成（旧代次地址）
    gates[0]!('vscode-webview://res/a.png')
    await first
    // 刷新后的重挂请求：不得命中旧代次 URI——解析器应被重新触达
    const second = s.send(id, { kind: 'image.request', sessionId: id, docUri: DOC_URI, reqId: 2, src: './a.png' })
    await Promise.resolve()
    expect(calls.length, '刷新后同 src 新请求应重新解析（旧代次 URI 不得入缓存）').toBe(2)
    gates[1]!('vscode-webview://res/a.png?v=1')
    await second
    const results = out.filter((m) => m.kind === 'image.result')
    expect(results[0]).toMatchObject({ reqId: 1, ok: true, src: 'vscode-webview://res/a.png' })
    expect(results[1]).toMatchObject({ reqId: 2, ok: true, src: 'vscode-webview://res/a.png?v=1' })
  })
})

// ---- 工单 #81：代码块复制的行尾归一（webview 出站恒为 LF） ----

describe('#81 codeblock.copy：按文档 EOL 归一后交剪贴板端口', () => {
  async function sendCopy(eol: 1 | 2): Promise<string[]> {
    const s = setup()
    s.doc.eol = eol
    const copies: string[] = []
    const id = s.session.attachPanel({
      send: () => undefined,
      writeClipboard: (text) => copies.push(text),
    })
    await ready10(s, id)
    await s.send(id, { kind: 'codeblock.copy', sessionId: id, docUri: DOC_URI, text: 'let a = 1\n\nconst b' })
    return copies
  }

  it('CRLF 文档：剪贴板收到 \r\n 文本（复制产物与文档行尾一致）', async () => {
    expect(await sendCopy(2)).toEqual(['let a = 1\r\n\r\nconst b'])
  })

  it('LF 文档：剪贴板收到原文（无二次转换）', async () => {
    expect(await sendCopy(1)).toEqual(['let a = 1\n\nconst b'])
  })

  it('docUri 不匹配或未 ready 的复制请求被丢弃', async () => {
    const s = setup()
    const copies: string[] = []
    const id = s.session.attachPanel({
      send: () => undefined,
      writeClipboard: (text) => copies.push(text),
    })
    await s.session.handleWebviewMessage(
      { kind: 'codeblock.copy', sessionId: id, docUri: DOC_URI, text: 'a' },
      id,
    )
    expect(copies).toEqual([])
    await ready10(s, id)
    await s.send(id, { kind: 'codeblock.copy', sessionId: id, docUri: 'file:///other.md', text: 'a' })
    expect(copies).toEqual([])
  })
})

describe('#69 clipboard.write：两变体路由到注入端口', () => {
  it('text 变体直写 writeClipboard（原样文本，不拼接）', async () => {
    const s = setup()
    const written: string[] = []
    const links: unknown[] = []
    const id = s.session.attachPanel({
      send: () => undefined,
      writeClipboard: (text) => written.push(text),
      writeHeadingLinkClipboard: (docUri, heading) => links.push([docUri, heading]),
    })
    await s.send(id, { kind: 'clipboard.write', text: '标题\n多行' })
    expect(written).toEqual(['标题\n多行'])
    expect(links).toEqual([])
  })

  it('CRLF 文档的 text 变体按权威行尾归一（LF 出站转 \r\n；#81 同 codeblock.copy——review-loops 修复）', async () => {
    const s = setup('段落一\r\n段落二')
    s.doc.eol = 2
    const written: string[] = []
    const id = s.session.attachPanel({
      send: () => undefined,
      writeClipboard: (text) => written.push(text),
    })
    await s.send(id, { kind: 'clipboard.write', text: '段落一\n段落二' })
    expect(written).toEqual(['段落一\r\n段落二'])
  })

  it('linkHeading 变体路由 writeHeadingLinkClipboard（docUri + 剥标记标题）', async () => {
    const s = setup()
    const written: unknown[] = []
    const links: Array<[string, string]> = []
    const id = s.session.attachPanel({
      send: () => undefined,
      writeClipboard: (text) => written.push(text),
      writeHeadingLinkClipboard: (docUri, heading) => links.push([docUri, heading]),
    })
    await s.send(id, {
      kind: 'clipboard.write',
      linkHeading: { docUri: 'file:///d%3A/notes/a.md', heading: '重点 结论' },
    })
    expect(links).toEqual([['file:///d%3A/notes/a.md', '重点 结论']])
    expect(written).toEqual([])
  })

  it('未注入端口的面板静默忽略（可选端口，无副作用）', async () => {
    const s = setup()
    const id = s.session.attachPanel({ send: () => undefined })
    await s.send(id, { kind: 'clipboard.write', text: 'x' })
    // 无异常即通过
  })

  it('linkBlock 变体路由 writeBlockLinkClipboard（docUri + 块 id，#162）', async () => {
    const s = setup()
    const written: unknown[] = []
    const headingLinks: unknown[] = []
    const blockLinks: Array<[string, string]> = []
    const id = s.session.attachPanel({
      send: () => undefined,
      writeClipboard: (text) => written.push(text),
      writeHeadingLinkClipboard: (docUri, heading) => headingLinks.push([docUri, heading]),
      writeBlockLinkClipboard: (docUri, blockId) => blockLinks.push([docUri, blockId]),
    })
    await s.send(id, {
      kind: 'clipboard.write',
      linkBlock: { docUri: 'file:///d%3A/notes/a.md', blockId: 'abcd' },
    })
    expect(blockLinks).toEqual([['file:///d%3A/notes/a.md', 'abcd']])
    expect(written).toEqual([])
    expect(headingLinks).toEqual([])
  })
})

it('表格另存仅接受本会话就绪面板发出的文本和指定格式，不把路径交给页面决定', async () => {
  const docUri = 'file:///d/table.md'
  const session = new DocumentSession(new FakeDoc('table'), { docUri })
  const exportTable = vi.fn()
  const sessionId = session.attachPanel({ send() {}, exportTable })
  const message = { kind: 'table.export', sessionId, docUri, format: 'csv', content: 'A,B\n1,2' } as const
  expect(isWebviewToHost(message)).toBe(true)
  expect(isWebviewToHost({ ...message, format: '../other' })).toBe(false)
  expect(isWebviewToHost({ ...message, content: {} })).toBe(false)
  expect(isWebviewToHost({ ...message, sourcePortId: '' })).toBe(false)
  await session.handleWebviewMessage(message, sessionId)
  await session.handleWebviewMessage({ kind: 'ready' }, sessionId)
  await session.handleWebviewMessage({ ...message, docUri: 'file:///other.md' }, sessionId)
  await session.handleWebviewMessage({ ...message, sessionId: 'other-panel' }, sessionId)
  expect(exportTable).not.toHaveBeenCalled()
  for (const format of ['csv', 'tsv', 'md'] as const) {
    await session.handleWebviewMessage({ ...message, format }, sessionId)
    expect(exportTable).toHaveBeenLastCalledWith(format, message.content, undefined)
  }
  expect(exportTable).toHaveBeenCalledTimes(3)
  await session.handleWebviewMessage({ ...message, sourcePortId: 'port-B' }, sessionId)
  expect(exportTable).toHaveBeenLastCalledWith('csv', message.content, 'port-B')
})

describe('图表导出路由（#111）', () => {
  it('diagram.export 转发注入端口，report 结果回来源面板', async () => {
    const doc = new FakeDoc('x')
    const s = new DocumentSession(doc, { docUri: 'file:///d/a.md' })
    const toWebview: HostToWebview[] = []
    const received: unknown[] = []
    const id = s.attachPanel({
      send: (m) => toWebview.push(m),
      exportDiagram: (payload, report) => {
        received.push(payload)
        report({ ok: false, reason: 'cancelled' })
      },
    })
    await s.handleWebviewMessage({ kind: 'ready' }, id)
    await s.handleWebviewMessage(
      {
        kind: 'diagram.export',
        sessionId: id,
        docUri: 'file:///d/a.md',
        reqId: 7,
        format: 'svg',
        fileName: 'mermaid-diagram.svg',
        content: '<svg/>',
      },
      id,
    )
    expect(received).toHaveLength(1)
    const result = toWebview.at(-1) as { kind: string; reqId: number; ok: boolean; reason?: string }
    expect(result.kind).toBe('diagram.export.result')
    expect(result.reqId).toBe(7)
    expect(result.ok).toBe(false)
    expect(result.reason).toBe('cancelled')
  })

  it('会话守卫：面板未就绪或 docUri 不匹配时静默丢弃（对齐 codeblock.copy）', async () => {
    const doc = new FakeDoc('x')
    const s = new DocumentSession(doc, { docUri: 'file:///d/a.md' })
    const toWebview: HostToWebview[] = []
    const received: unknown[] = []
    const id = s.attachPanel({
      send: (m) => toWebview.push(m),
      exportDiagram: (payload, report) => {
        received.push(payload)
        report({ ok: true })
      },
    })
    // 未 ready：丢弃
    await s.handleWebviewMessage(
      {
        kind: 'diagram.export',
        sessionId: id,
        docUri: 'file:///d/a.md',
        reqId: 9,
        format: 'svg',
        fileName: 'a.svg',
        content: '<svg/>',
      },
      id,
    )
    // ready 后 docUri 不匹配：同样丢弃
    await s.handleWebviewMessage({ kind: 'ready' }, id)
    await s.handleWebviewMessage(
      {
        kind: 'diagram.export',
        sessionId: id,
        docUri: 'file:///d/other.md',
        reqId: 10,
        format: 'svg',
        fileName: 'a.svg',
        content: '<svg/>',
      },
      id,
    )
    expect(received).toHaveLength(0)
    expect(toWebview.filter((m) => m.kind === 'diagram.export.result')).toHaveLength(0)
  })

  it('未注入导出端口：回报 invalid（不抛错）', async () => {
    const doc = new FakeDoc('x')
    const s = new DocumentSession(doc, { docUri: 'file:///d/a.md' })
    const toWebview: HostToWebview[] = []
    const id = s.attachPanel({ send: (m) => toWebview.push(m) })
    await s.handleWebviewMessage({ kind: 'ready' }, id)
    await s.handleWebviewMessage(
      {
        kind: 'diagram.export',
        sessionId: id,
        docUri: 'file:///d/a.md',
        reqId: 8,
        format: 'png',
        fileName: 'x.png',
        content: 'aGk=',
      },
      id,
    )
    const result = toWebview.at(-1) as { kind: string; reason?: string }
    expect(result.kind).toBe('diagram.export.result')
    expect(result.reason).toBe('invalid')
  })
})

describe('定位意图送达确认与补发边界（#163 验收反馈：已送达定位不得重播）', () => {
  /** postToPanel 发出的 view.locate 计入 sent；重握手（再次 ready）后
   *  出现的 view.locate 即补发。ack 送达确认前补发兜底，送达后由 webview
   *  持久化锚点接管恢复，宿主不再重播——用户手动移位不被历史程序定位拉回 */
  const locatesOf = (s: ReturnType<typeof setup>, id: string) =>
    s.sent
      .get(id)!
      .filter((m): m is Extract<HostToWebview, { kind: 'view.locate' }> => m.kind === 'view.locate')
  const locateOffsets = (s: ReturnType<typeof setup>, id: string) => locatesOf(s, id).map((m) => m.offset)
  const ackLocate = (s: ReturnType<typeof setup>, id: string) => {
    const locate = locatesOf(s, id).at(-1)!
    return s.send(id, { kind: 'view.locate.ack', offset: locate.offset, locateId: locate.locateId })
  }

  it.each([[4999, [7, 7]], [5000, [7]]] as const)(
    '普通定位休眠后经过 %dms：只在 5 秒内重放', async (elapsed, expected) => {
      vi.useFakeTimers()
      const s = setup('# 标题\n\n正文段落\n')
      try {
        const id = s.attach()
        await readyPanel(s, id)
        s.session.postToPanel(id, { kind: 'view.locate', offset: 7, head: 9 })
        s.session.hibernatePanel(id)
        await vi.advanceTimersByTimeAsync(elapsed)
        await s.send(id, { kind: 'ready' })
        expect(locateOffsets(s, id)).toEqual(expected)
      } finally { s.session.dispose(); vi.useRealTimers() }
    },
  )

  it('定位未送达（面板重载竞态）：重握手补发兜底保持', async () => {
    const s = setup('# 标题\n\n正文段落\n')
    const id = s.attach()
    await readyPanel(s, id)
    s.session.postToPanel(id, { kind: 'view.locate', offset: 7 })
    // webview 实例在定位消息送达前销毁：ack 不会到来，重握手补发兜底
    // （重握手不走 readyPanel——补发时 init 不是末条消息）
    await s.send(id, { kind: 'ready' })
    expect(locateOffsets(s, id)).toEqual([7, 7])
  })

  it('送达确认后：重握手不再补发（用户手动移位不被拉回）', async () => {
    const s = setup('# 标题\n\n正文段落\n')
    const id = s.attach()
    await readyPanel(s, id)
    s.session.postToPanel(id, { kind: 'view.locate', offset: 7 })
    await ackLocate(s, id)
    await s.send(id, { kind: 'ready' })
    expect(locateOffsets(s, id)).toEqual([7])
  })

  it('陈旧 ack（offset 与待送达意图不一致）不清除：仍补发', async () => {
    const s = setup('# 标题\n\n正文段落\n')
    const id = s.attach()
    await readyPanel(s, id)
    s.session.postToPanel(id, { kind: 'view.locate', offset: 7 })
    // 连续两次跳转中前一次的 ack 迟到：不得误清后一次的待送达意图
    await s.send(id, { kind: 'view.locate.ack', offset: 3, locateId: locatesOf(s, id).at(-1)!.locateId })
    await s.send(id, { kind: 'ready' })
    expect(locateOffsets(s, id)).toEqual([7, 7])
  })

  it('ack 后新定位重新进入待送达态：重握手补发新意图', async () => {
    const s = setup('# 标题\n\n正文段落\n')
    const id = s.attach()
    await readyPanel(s, id)
    s.session.postToPanel(id, { kind: 'view.locate', offset: 7 })
    await ackLocate(s, id)
    s.session.postToPanel(id, { kind: 'view.locate', offset: 12 })
    await s.send(id, { kind: 'ready' })
    expect(locateOffsets(s, id)).toEqual([7, 12, 12])
  })

  it('同 offset 的旧定位 ACK 不能清理更新的普通定位', async () => {
    const s = setup('正文段落')
    const id = s.attach()
    await readyPanel(s, id)
    s.session.postToPanel(id, { kind: 'view.locate', offset: 1, head: 2 })
    const previous = locatesOf(s, id).at(-1)!
    s.session.postToPanel(id, { kind: 'view.locate', offset: 1, head: 3 })
    const latest = locatesOf(s, id).at(-1)!
    expect(latest.locateId).not.toBe(previous.locateId)
    await s.send(id, { kind: 'view.locate.ack', offset: previous.offset, locateId: previous.locateId })
    await s.send(id, { kind: 'ready' })
    expect(locatesOf(s, id).at(-1)).toEqual(latest)
    expect(locatesOf(s, id)).toHaveLength(3)
    await ackLocate(s, id)
  })

  it('带 head 的定位（#318）：重握手补发仍带同 head，不降级为单点', async () => {
    const s = setup('# 标题\n\n正文段落\n')
    const id = s.attach()
    await readyPanel(s, id)
    s.session.postToPanel(id, { kind: 'view.locate', offset: 7, head: 10 })
    await s.send(id, { kind: 'ready' })
    const locates = s.sent.get(id)!.filter((m): m is Extract<HostToWebview, { kind: 'view.locate' }> =>
      m.kind === 'view.locate')
    expect(locates.map((m) => m.offset)).toEqual([7, 7])
    expect(locates[0]).toMatchObject({ head: 10 })
    expect(locates[1], '补发不得丢弃 head（区间选区降级为单点）').toMatchObject({ head: 10 })
  })

  it('带 head 的定位 ACK 对账：以 locateId 和 offset 确认区间意图', async () => {
    const s = setup('# 标题\n\n正文段落\n')
    const id = s.attach()
    await readyPanel(s, id)
    s.session.postToPanel(id, { kind: 'view.locate', offset: 7, head: 10 })
    await ackLocate(s, id)
    await s.send(id, { kind: 'ready' })
    // 送达确认后不再补发：head 由 locateId 绑定，不需在 ACK 回传。
    expect(locateOffsets(s, id)).toEqual([7])
  })
})

// ---- 工单 #220：悬停浮层的来源资源路由（B 身份图片解析与链接跳转） ----
// A 悬停查看 B 时，B 内图片/链接以 B 为来源目录解析：webview 在既有
// image.request / link.activate / wikilink.activate 通道上附 sourceDocUri
//（B 的 fsPath）。会话侧守卫：只有本面板**实际送达过 hover.result 成功
// 回包**的目标才能作为来源（不信任前端任意 URI）；来源化图片解析不进
// 主缓存/去重表（浮层短生命周期，跨开缓存属 #224 有界缓存）。
describe('#220 来源资源：hover.result 来源记录与守卫路由', () => {
  const B_PATH = 'D:\\notes\\sub\\b.md'
  it('#794 授权要求活动来源租约，不能借历史送达、冒名或退订后继续', async () => {
    const s = setup()
    const out: HostToWebview[] = []
    const seen: Array<{ source?: string; version?: number; current(): boolean }> = []
    const id = s.session.attachPanel({
      send: m => out.push(m),
      readHoverTarget: (_, report) => report(mdReadOutcome(B_PATH, 'sub/b.md', '![](../x.png)', 9)),
      resolveImageAccess: input => {
        if (input.current()) seen.push(input)
        return Promise.resolve({ ok: false, reason: 'blocked' })
      },
    })
    await ready10(s, id)
    const request = { kind: 'image.request', docUri: DOC_URI, sessionId: id, reqId: 5,
      src: '../x.png', sourceDocUri: B_PATH, occurrence: 'b', access: 'request' } as const
    await s.send(id, request)
    await s.send(id, { kind: 'hover.request', sessionId: id, docUri: DOC_URI, reqId: 1,
      instanceId: 'b', sourceStart: 0, sourceEnd: 5, target: 'sub/b', retainSource: true })
    const response = out.find(m => m.kind === 'hover.result')
    if (!response || response.kind !== 'hover.result' || !response.ok || !response.sourceLeaseId) throw new Error('no lease')
    await s.send(id, request)
    expect(seen).toHaveLength(0)
    expect(s.session.retainHoverSource(id, B_PATH, 'b', response.sourceLeaseId)).toBe(true)
    await s.send(id, { ...request, occurrence: 'other' })
    await s.send(id, request)
    expect(seen).toHaveLength(1)
    expect(seen[0]).toMatchObject({ source: B_PATH, version: 9 })
    await s.send(id, { kind: 'hover.unwatch', docUri: DOC_URI, sessionId: id, fsPath: B_PATH, instanceId: 'b' })
    expect(seen[0]!.current()).toBe(false)
    await s.send(id, request)
    expect(seen).toHaveLength(1)
  })

  interface SourcedHarness {
    s: ReturnType<typeof setup>
    id: string
    resolveCalls: Array<{ src: string; sourceDocUri?: string }>
    linkIntents: unknown[]
    wikilinkIntents: unknown[]
    out: HostToWebview[]
  }

  function sourcedSetup(): SourcedHarness {
    const s = setup()
    const resolveCalls: SourcedHarness['resolveCalls'] = []
    const linkIntents: unknown[] = []
    const wikilinkIntents: unknown[] = []
    const out: HostToWebview[] = []
    const id = s.session.attachPanel({
      send: (m) => out.push(m),
      readHoverTarget: (_payload, report) => {
        report(mdReadOutcome(B_PATH, 'sub/b.md', '# B\n', 1, { start: 0, end: 5 }))
      },
      resolveImage: async (src, sourceDocUri) => {
        resolveCalls.push({ src, sourceDocUri })
        return { ok: true, src: `res://${sourceDocUri ?? 'panel'}#${src}` }
      },
      openLink: (intent) => linkIntents.push(intent),
      openWikilink: (intent) => wikilinkIntents.push(intent),
    })
    return { s, id, resolveCalls, linkIntents, wikilinkIntents, out }
  }

  async function hoverServeB(t: SourcedHarness): Promise<void> {
    await ready10(t.s, t.id)
    await t.s.send(t.id, {
      kind: 'hover.request', sessionId: t.id, docUri: DOC_URI,
      reqId: 1, instanceId: 'hover-1', sourceStart: 0, sourceEnd: 5, target: 'sub/b',
    })
  }

  it('hover.result 成功送达后记录来源：sourceDocUri 匹配的 image.request 透传给解析器', async () => {
    const t = sourcedSetup()
    await hoverServeB(t)
    await t.s.send(t.id, {
      kind: 'image.request', sessionId: t.id, docUri: DOC_URI,
      reqId: 7, src: './img.png', sourceDocUri: B_PATH,
    })
    expect(t.resolveCalls).toEqual([{ src: './img.png', sourceDocUri: B_PATH }])
    expect(t.out.filter((m) => m.kind === 'image.result')).toEqual([
      { kind: 'image.result', reqId: 7, ok: true, src: `res://${B_PATH}#./img.png` },
    ])
  })

  it('来源守卫：未送达过该目标的 sourceDocUri 请求静默丢弃（不触达解析器不回发）', async () => {
    const t = sourcedSetup()
    await ready10(t.s, t.id)
    // 未 hover：任意 sourceDocUri 丢弃
    await t.s.send(t.id, {
      kind: 'image.request', sessionId: t.id, docUri: DOC_URI,
      reqId: 1, src: './img.png', sourceDocUri: B_PATH,
    })
    expect(t.resolveCalls).toEqual([])
    // hover 成功后：不匹配的来源（前端伪造任意路径）丢弃
    await hoverServeB(t)
    await t.s.send(t.id, {
      kind: 'image.request', sessionId: t.id, docUri: DOC_URI,
      reqId: 2, src: './img.png', sourceDocUri: 'C:\\任意\\目录.md',
    })
    expect(t.resolveCalls).toEqual([])
    expect(t.out.filter((m) => m.kind === 'image.result')).toHaveLength(0)
  })

  it('来源化图片解析不进主缓存/去重表：同 src 重复请求每次触达解析器', async () => {
    const t = sourcedSetup()
    await hoverServeB(t)
    for (const reqId of [1, 2]) {
      await t.s.send(t.id, {
        kind: 'image.request', sessionId: t.id, docUri: DOC_URI,
        reqId, src: './img.png', sourceDocUri: B_PATH,
      })
    }
    expect(t.resolveCalls, '来源化路径无会话缓存（浮层短生命周期）').toHaveLength(2)
    // 主文档路径（无 sourceDocUri）缓存语义不受影响：同 src 两次只解析一次
    for (const reqId of [3, 4]) {
      await t.s.send(t.id, {
        kind: 'image.request', sessionId: t.id, docUri: DOC_URI,
        reqId, src: './img.png',
      })
    }
    expect(t.resolveCalls).toHaveLength(3)
  })

  it('来源化解析异常收敛 read-error 回发（不静默吞掉浮层内图片）', async () => {
    const s = setup()
    const out: HostToWebview[] = []
    const id = s.session.attachPanel({
      send: (m) => out.push(m),
      readHoverTarget: (_payload, report) => {
        report(mdReadOutcome(B_PATH, 'sub/b.md', '# B\n', 1, { start: 0, end: 5 }))
      },
      resolveImage: async () => {
        throw new Error('boom')
      },
    })
    await ready10(s, id)
    await s.send(id, {
      kind: 'hover.request', sessionId: id, docUri: DOC_URI,
      reqId: 1, instanceId: 'hover-1', sourceStart: 0, sourceEnd: 5, target: 'sub/b',
    })
    await s.send(id, {
      kind: 'image.request', sessionId: id, docUri: DOC_URI,
      reqId: 9, src: './img.png', sourceDocUri: B_PATH,
    })
    expect(out.filter((m) => m.kind === 'image.result')).toEqual([
      { kind: 'image.result', reqId: 9, ok: false, reason: 'read-error', detail: undefined },
    ])
  })

  it('link.activate / wikilink.activate：sourceDocUri 匹配来源记录时透传；不匹配丢弃', async () => {
    const t = sourcedSetup()
    await hoverServeB(t)
    await t.s.send(t.id, {
      kind: 'link.activate', sessionId: t.id, docUri: DOC_URI,
      href: 'c.md', srcStart: 0, srcEnd: 3, sourceDocUri: B_PATH,
    })
    await t.s.send(t.id, {
      kind: 'wikilink.activate', sessionId: t.id, docUri: DOC_URI,
      target: 'C 笔记', srcStart: 0, srcEnd: 3, sourceDocUri: B_PATH,
    })
    expect(t.linkIntents).toEqual([
      { href: 'c.md', srcStart: 0, srcEnd: 3, sourceDocUri: B_PATH },
    ])
    expect(t.wikilinkIntents).toEqual([
      { target: 'C 笔记', srcStart: 0, srcEnd: 3, sourceDocUri: B_PATH },
    ])
    // 不匹配的来源：丢弃（不回落到面板自身文档解析——B 内链接按 A 目录
    // 解析是错误语义，宁可不动作）
    await t.s.send(t.id, {
      kind: 'link.activate', sessionId: t.id, docUri: DOC_URI,
      href: 'c.md', srcStart: 0, srcEnd: 3, sourceDocUri: 'C:\\伪造.md',
    })
    expect(t.linkIntents).toHaveLength(1)
    // 无 sourceDocUri 的常规链接（主视图点击）不受影响
    await t.s.send(t.id, {
      kind: 'link.activate', sessionId: t.id, docUri: DOC_URI,
      href: 'a-dir.md', srcStart: 0, srcEnd: 3,
    })
    expect(t.linkIntents).toHaveLength(2)
    expect(t.linkIntents[1]).toEqual({ href: 'a-dir.md', srcStart: 0, srcEnd: 3 })
  })

  it('hover.result 失败不记录来源：其后 sourced 请求丢弃', async () => {
    const s = setup()
    const resolveCalls: unknown[] = []
    const out: HostToWebview[] = []
    const id = s.session.attachPanel({
      send: (m) => out.push(m),
      readHoverTarget: (_payload, report) => {
        report({ ok: false, reason: 'not-found' })
      },
      resolveImage: async (src) => {
        resolveCalls.push(src)
        return { ok: true, src: 'res://x' }
      },
    })
    await ready10(s, id)
    await s.send(id, {
      kind: 'hover.request', sessionId: id, docUri: DOC_URI,
      reqId: 1, instanceId: 'hover-1', sourceStart: 0, sourceEnd: 5, target: 'missing',
    })
    await s.send(id, {
      kind: 'image.request', sessionId: id, docUri: DOC_URI,
      reqId: 2, src: './img.png', sourceDocUri: B_PATH,
    })
    expect(resolveCalls).toEqual([])
    expect(out.filter((m) => m.kind === 'image.result')).toHaveLength(0)
  })

  it('P2-11 image.export：sourceDocUri 匹配来源记录时透传导出端口；未送达来源丢弃', async () => {
    const s = setup()
    const out: HostToWebview[] = []
    const exportCalls: Array<{ src: string; sourceDocUri?: string }> = []
    const id = s.session.attachPanel({
      send: (m) => out.push(m),
      readHoverTarget: (_payload, report) => {
        report(mdReadOutcome(B_PATH, 'sub/b.md', '# B\n', 1, { start: 0, end: 5 }))
      },
      exportImage: (payload, report) => {
        exportCalls.push({ src: payload.src, sourceDocUri: payload.sourceDocUri })
        report({ ok: true })
      },
    })
    await ready10(s, id)
    await s.send(id, {
      kind: 'hover.request', sessionId: id, docUri: DOC_URI,
      reqId: 1, instanceId: 'hover-1', sourceStart: 0, sourceEnd: 5, target: 'sub/b',
    })
    // 送达过的 B 目标：透传（provider 端按 B 目录解析——集成层断言磁盘）
    await s.send(id, {
      kind: 'image.export', sessionId: id, docUri: DOC_URI,
      reqId: 1, src: './img.png', fileName: 'img.png', sourceDocUri: B_PATH,
    })
    expect(exportCalls).toEqual([{ src: './img.png', sourceDocUri: B_PATH }])
    expect(out.filter((m) => m.kind === 'image.export.result')).toEqual([
      { kind: 'image.export.result', reqId: 1, ok: true },
    ])
    // 未送达过的来源：静默丢弃（不信任前端任意 URI，不回落 A 目录导出）
    await s.send(id, {
      kind: 'image.export', sessionId: id, docUri: DOC_URI,
      reqId: 2, src: './img.png', fileName: 'img.png', sourceDocUri: 'C:\\伪造\\目录.md',
    })
    expect(exportCalls).toHaveLength(1)
    expect(out.filter((m) => m.kind === 'image.export.result')).toHaveLength(1)
  })
})

// ---- 工单 #222：来源记录集合化（嵌入卡片与悬停浮层多目标共存） ----
describe('#222 来源集合：嵌入与悬停多目标同面板在场', () => {
  const B_PATH = 'D:\notes\sub\b.md'
  const C_PATH = 'D:\notes\sub\c.md'

  it('先后读取 B（嵌入）与 C（悬停）：两目标的 sourceDocUri 请求均放行（单值守卫会误杀）', async () => {
    const s = setup()
    const resolveCalls: Array<{ src: string; sourceDocUri?: string }> = []
    const linkIntents: unknown[] = []
    const out: HostToWebview[] = []
    let serve = 0
    const id = s.session.attachPanel({
      send: (m) => out.push(m),
      readHoverTarget: (_payload, report) => {
        serve += 1
        report(
          serve === 1
            ? mdReadOutcome(B_PATH, 'sub/b.md', '# B\n', 1, { start: 0, end: 5 })
            : mdReadOutcome(C_PATH, 'sub/c.md', '# C\n', 1, { start: 0, end: 5 }),
        )
      },
      resolveImage: async (src, sourceDocUri) => {
        resolveCalls.push({ src, sourceDocUri })
        return { ok: true, src: `res://${sourceDocUri ?? 'p'}#${src}` }
      },
      openLink: (intent) => linkIntents.push(intent),
    })
    await ready10(s, id)
    // 嵌入卡片装载 B（hover.request）→ 悬停浮层再读取 C：两个来源同时在记录
    await s.send(id, { kind: 'hover.request', sessionId: id, docUri: DOC_URI, reqId: 1, instanceId: 'embed-1', sourceStart: 0, sourceEnd: 8, target: 'sub/b' })
    await s.send(id, { kind: 'hover.request', sessionId: id, docUri: DOC_URI, reqId: 2, instanceId: 'hover-1', sourceStart: 10, sourceEnd: 16, target: 'sub/c' })
    // B 内图片（嵌入卡片在场）与 C 内链接（浮层在场）同时放行
    await s.send(id, { kind: 'image.request', sessionId: id, docUri: DOC_URI, reqId: 3, src: './b-img.png', sourceDocUri: B_PATH })
    await s.send(id, { kind: 'link.activate', sessionId: id, docUri: DOC_URI, href: 'd.md', srcStart: 0, srcEnd: 3, sourceDocUri: C_PATH })
    expect(resolveCalls).toEqual([{ src: './b-img.png', sourceDocUri: B_PATH }])
    expect(linkIntents).toEqual([{ href: 'd.md', srcStart: 0, srcEnd: 3, sourceDocUri: C_PATH }])
    // 伪造来源仍丢弃
    await s.send(id, { kind: 'image.request', sessionId: id, docUri: DOC_URI, reqId: 4, src: './x.png', sourceDocUri: 'D:\伪造.md' })
    expect(resolveCalls).toHaveLength(1)
  })
})

// ---- P2-2 / P3-2（review 修复）：hover.watch 来源校验查询面与集合触达序 ----
// P2-2：provider 层 watch 登记前校验 fsPath ∈ 该会话 hoverSourceFsPaths（watch
// 总在成功装载后，集合已含目标）——本 describe 钉查询面语义（伪造越界 watch
// 的判定基准）；provider 接线为薄 if。P3-2：已存在成员重读时移到队尾（插入
// 序 = 淘汰序改最近读取序），活跃目标不被上限淘汰（上限对齐
// HOVER_REFRESH_DEFAULTS.embedEntryLimit——嵌入实例状态库同容量，修 4）。
describe('#224 P2-2/P3-2：来源集合查询面与重读触达', () => {
  interface HoverSetup {
    s: ReturnType<typeof setup>
    id: string
    served: string[]
    results: HostToWebview[]
  }

  /** readHoverTarget 按 target 原文直供对应 fsPath（b1 → D:\notes\b1.md） */
  function hoverByTargetSetup(): HoverSetup {
    const s = setup()
    const served: string[] = []
    const results: HostToWebview[] = []
    const id = s.session.attachPanel({
      send: (message) => { results.push(message) },
      readHoverTarget: (payload, report) => {
        const target = payload.target
        served.push(target)
        report(mdReadOutcome(`D:\\notes\\${target}.md`, `${target}.md`, '# t\n', 1, { start: 0, end: 4 }))
      },
    })
    return { s, id, served, results }
  }

  async function readTarget(t: HoverSetup, seq: number, target: string): Promise<void> {
    await t.s.send(t.id, {
      kind: 'hover.request', sessionId: t.id, docUri: DOC_URI,
      reqId: seq, instanceId: `inst-${seq}`, sourceStart: 0, sourceEnd: 4, target,
    })
  }

  it('P2-2 hasHoverSource：未读取过为 false、成功读取后为 true、失败读取不记录、未知会话为 false', async () => {
    const t = hoverByTargetSetup()
    await ready10(t.s, t.id)
    expect(t.s.session.hasHoverSource(t.id, 'D:\\notes\\b.md')).toBe(false) // 未读取
    expect(t.s.session.hasHoverSource('unknown-session', 'D:\\notes\\b.md')).toBe(false)
    await readTarget(t, 1, 'b')
    expect(t.s.session.hasHoverSource(t.id, 'D:\\notes\\b.md')).toBe(true)
    expect(t.s.session.hasHoverSource(t.id, 'D:\\notes\\伪造.md')).toBe(false)
    // 失败读取不记录（read-failed 端口）
    const s2 = setup()
    const id2 = s2.session.attachPanel({
      send: () => {},
      readHoverTarget: (_p, report) => report({ ok: false, reason: 'read-failed' }),
    })
    await ready10(s2, id2)
    await s2.send(id2, {
      kind: 'hover.request', sessionId: id2, docUri: DOC_URI,
      reqId: 1, instanceId: 'x', sourceStart: 0, sourceEnd: 4, target: 'missing',
    })
    expect(s2.session.hasHoverSource(id2, 'D:\\notes\\missing.md')).toBe(false)
  })

  async function retained(t: HoverSetup, seq: number, target: string): Promise<string | undefined> {
    await t.s.send(t.id, {
      kind: 'hover.request', sessionId: t.id, docUri: DOC_URI,
      reqId: seq, instanceId: `read-${seq}`, sourceStart: 0, sourceEnd: 4, target,
      retainSource: true,
    } as WebviewToHost)
    const result = t.results.at(-1) as { sourceLeaseId?: string }
    return result.sourceLeaseId
  }

  it('#242 相同缓存内容的两次成功送达生成独立租约，释放其中一个不释放另一个', async () => {
    const t = hoverByTargetSetup()
    await ready10(t.s, t.id)
    const one = await retained(t, 1, 'B')
    const two = await retained(t, 2, 'B')
    expect(one).not.toBe(two)
    expect(t.served).toEqual(['B']) // 读取缓存共享，租约不共享。
    await t.s.send(t.id, { kind: 'hover.source.release', sessionId: t.id, docUri: DOC_URI, sourceLeaseId: one! })
    for (let i = 3; i <= 70; i++) await readTarget(t, i, `fresh${i}`)
    expect(t.s.session.hasHoverSource(t.id, 'D:\\notes\\B.md')).toBe(true)
    expect(t.s.session.retainHoverSource(t.id, 'D:\\notes\\B.md', 'second', two)).toBe(true)
    expect(t.s.session.retainHoverSource(t.id, 'D:\\notes\\B.md', 'first', one)).toBe(false)
  })

  it('#242 租约只转交到配对目标及会话；消耗后不能跨 occurrence 重用，release幂等', async () => {
    const t = hoverByTargetSetup()
    await ready10(t.s, t.id)
    const lease = await retained(t, 1, 'B')
    expect(lease).toBeDefined()
    await readTarget(t, 2, 'C')
    expect(t.s.session.retainHoverSource(t.id, 'D:\\notes\\C.md', 'wrong', lease)).toBe(false)
    expect(t.s.session.retainHoverSource('foreign-panel', 'D:\\notes\\B.md', 'wrong', lease)).toBe(false)
    expect(t.s.session.retainHoverSource(t.id, 'D:\\notes\\B.md', 'owner', lease)).toBe(true)
    expect(t.s.session.retainHoverSource(t.id, 'D:\\notes\\B.md', 'owner', lease)).toBe(true)
    expect(t.s.session.retainHoverSource(t.id, 'D:\\notes\\B.md', 'other-occurrence', lease)).toBe(false)
    for (let i = 0; i < 2; i++) await t.s.send(t.id, { kind: 'hover.source.release', sessionId: t.id,
      docUri: DOC_URI, sourceLeaseId: lease! })
    expect(t.s.session.hasHoverSource(t.id, 'D:\\notes\\B.md')).toBe(true)
    await t.s.send(t.id, { kind: 'hover.unwatch', sessionId: t.id, docUri: DOC_URI,
      fsPath: 'D:\\notes\\B.md', instanceId: 'owner' })
    for (let i = 3; i <= 70; i++) await readTarget(t, i, `fresh${i}`)
    expect(t.s.session.hasHoverSource(t.id, 'D:\\notes\\B.md')).toBe(false)
    expect(t.s.session.retainHoverSource(t.id, 'D:\\notes\\B.md', 'owner', lease)).toBe(false)
  })

  it('#242 待订阅租约显式释放后恢复可淘汰，错误结果不授予租约', async () => {
    const t = hoverByTargetSetup()
    await ready10(t.s, t.id)
    const lease = await retained(t, 1, 'B')
    for (let i = 2; i <= 70; i++) await readTarget(t, i, `fresh${i}`)
    expect(t.s.session.hasHoverSource(t.id, 'D:\\notes\\B.md')).toBe(true)
    await t.s.send(t.id, { kind: 'hover.source.release', sessionId: t.id, docUri: DOC_URI, sourceLeaseId: lease! })
    await readTarget(t, 71, 'fresh71')
    expect(t.s.session.hasHoverSource(t.id, 'D:\\notes\\B.md')).toBe(false)
    const s = setup()
    const results: HostToWebview[] = []
    const id = s.session.attachPanel({ send: (m) => { results.push(m) },
      readHoverTarget: (_payload, report) => report({ ok: false, reason: 'not-found' }) })
    await ready10(s, id)
    await s.send(id, { kind: 'hover.request', sessionId: id, docUri: DOC_URI, reqId: 1,
      instanceId: 'missing', sourceStart: 0, sourceEnd: 1, target: 'missing', retainSource: true })
    expect(results.find((m) => m.kind === 'hover.result')).not.toHaveProperty('sourceLeaseId')
  })

  it('#242 审查修复：旧目标退订不能撤销已送达新目标的待订阅租约', async () => {
    const t = hoverByTargetSetup()
    await ready10(t.s, t.id)
    for (let i = 1; i <= 65; i++) {
      await readTarget(t, i, `old${i}`)
      await t.s.send(t.id, { kind: 'hover.watch', sessionId: t.id, docUri: DOC_URI,
        fsPath: `D:\\notes\\old${i}.md`, instanceId: `occ-${i}` })
    }
    const sourceLeaseId = await retained(t, 100, 'new')
    expect(t.s.session.hasHoverSource(t.id, 'D:\\notes\\new.md')).toBe(true)
    await t.s.send(t.id, { kind: 'hover.unwatch', sessionId: t.id, docUri: DOC_URI,
      fsPath: 'D:\\notes\\old65.md', instanceId: 'occ-65' })
    expect(t.s.session.hasHoverSource(t.id, 'D:\\notes\\new.md')).toBe(true)
    await t.s.send(t.id, { kind: 'hover.watch', sessionId: t.id, docUri: DOC_URI,
      fsPath: 'D:\\notes\\new.md', instanceId: 'occ-65', sourceLeaseId } as WebviewToHost)
    expect(t.s.session.hasHoverSource(t.id, 'D:\\notes\\new.md')).toBe(true)
  })

  it('#242 审查修复：两个成功回包待订阅时，后一个读取不能回收前一个来源', async () => {
    const t = hoverByTargetSetup()
    await ready10(t.s, t.id)
    for (let i = 1; i <= 64; i++) {
      await readTarget(t, i, `active${i}`)
      await t.s.send(t.id, { kind: 'hover.watch', sessionId: t.id, docUri: DOC_URI,
        fsPath: `D:\\notes\\active${i}.md`, instanceId: `occ-${i}` })
    }
    const sourceLeaseId = await retained(t, 100, 'pendingB')
    expect(t.s.session.hasHoverSource(t.id, 'D:\\notes\\pendingB.md')).toBe(true)
    await retained(t, 101, 'pendingC')
    expect(t.s.session.hasHoverSource(t.id, 'D:\\notes\\pendingB.md')).toBe(true)
    await t.s.send(t.id, { kind: 'hover.watch', sessionId: t.id, docUri: DOC_URI,
      fsPath: 'D:\\notes\\pendingB.md', instanceId: 'pending-B', sourceLeaseId } as WebviewToHost)
    expect(t.s.session.hasHoverSource(t.id, 'D:\\notes\\pendingB.md')).toBe(true)
  })

  it('#242 全部来源仍活跃时，新送达目标保留授权直到订阅，不能立即被容量回收', async () => {
    const t = hoverByTargetSetup()
    await ready10(t.s, t.id)
    for (let i = 0; i < 65; i++) {
      await readTarget(t, i + 1, `active${i}`)
      await t.s.send(t.id, { kind: 'hover.watch', sessionId: t.id, docUri: DOC_URI,
        fsPath: `D:\\notes\\active${i}.md`, instanceId: `inst-${i}` })
    }
    expect(t.s.session.hasHoverSource(t.id, 'D:\\notes\\active64.md')).toBe(true)
    expect(t.s.session.hasHoverSource(t.id, 'D:\\notes\\active0.md')).toBe(true)
    t.s.session.dispose()
    expect(t.s.session.hasHoverSource(t.id, 'D:\\notes\\active0.md')).toBe(false)
  })

  it('#242 已释放面板的迟到成功读取不发送结果或重新持有来源', async () => {
    const s = setup()
    const sent: HostToWebview[] = []
    let deliver = (): void => {}
    const id = s.session.attachPanel({
      send: (msg) => { sent.push(msg) },
      readHoverTarget: (_payload, report) => {
        deliver = () => report(mdReadOutcome('D:\\notes\\late.md', 'late.md', '# late'))
      },
    })
    await ready10(s, id)
    const pending = s.send(id, { kind: 'hover.request', sessionId: id, docUri: DOC_URI,
      reqId: 1, instanceId: 'late', sourceStart: 0, sourceEnd: 1, target: 'late' })
    s.session.detachPanel(id)
    deliver()
    await pending
    expect(sent.some((m) => m.kind === 'hover.result')).toBe(false)
    expect(s.session.hasHoverSource(id, 'D:\\notes\\late.md')).toBe(false)
  })

  it('#242 活跃来源按 occurrence 固定，容量只淘汰未订阅目标，最终释放恢复可淘汰', async () => {
    const t = hoverByTargetSetup()
    await ready10(t.s, t.id)
    await readTarget(t, 1, 'active')
    for (const instanceId of ['left', 'right']) {
      await t.s.send(t.id, { kind: 'hover.watch', sessionId: t.id, docUri: DOC_URI,
        fsPath: 'D:\\notes\\active.md', instanceId })
    }
    const fill = async (base: number): Promise<void> => {
      for (let i = 0; i < 66; i++) await readTarget(t, base + i, `fresh${base + i}`)
    }
    await fill(10)
    expect(t.s.session.hasHoverSource(t.id, 'D:\\notes\\active.md')).toBe(true)
    for (let i = 0; i < 2; i++) {
      await t.s.send(t.id, { kind: 'hover.unwatch', sessionId: t.id, docUri: DOC_URI,
        fsPath: 'D:\\notes\\active.md', instanceId: 'left' })
    }
    await fill(100)
    expect(t.s.session.hasHoverSource(t.id, 'D:\\notes\\active.md')).toBe(true)
    await t.s.send(t.id, { kind: 'hover.unwatch', sessionId: t.id, docUri: DOC_URI,
      fsPath: 'D:\\notes\\active.md', instanceId: 'right' })
    await fill(200)
    expect(t.s.session.hasHoverSource(t.id, 'D:\\notes\\active.md')).toBe(false)
    t.s.session.detachPanel(t.id)
    expect(t.s.session.hasHoverSource(t.id, 'D:\\notes\\active.md')).toBe(false)
  })

  it('P3-2 重读触达：已存在成员重读后移到队尾，超限淘汰按最近读取序（活跃目标不被淘汰）', async () => {
    const t = hoverByTargetSetup()
    await ready10(t.s, t.id)
    // 装满上限个不同目标（t01..tNN，插入序 t01 最旧；上限与嵌入实例
    // 状态库 embedEntryLimit 对齐——修 4）
    const limit = HOVER_REFRESH_DEFAULTS.embedEntryLimit
    for (let i = 1; i <= limit; i++) {
      await readTarget(t, i, `t${String(i).padStart(2, '0')}`)
    }
    expect(t.s.session.hasHoverSource(t.id, 'D:\\notes\\t01.md')).toBe(true)
    // 重读 t01（活跃目标触达 → 移到队尾）
    await readTarget(t, limit + 1, 't01')
    // 新目标入集合：淘汰的应是最久未读的 t02（而非触达过的 t01）
    await readTarget(t, limit + 2, 't99')
    expect(t.s.session.hasHoverSource(t.id, 'D:\\notes\\t01.md')).toBe(true)
    expect(t.s.session.hasHoverSource(t.id, 'D:\\notes\\t02.md')).toBe(false)
    expect(t.s.session.hasHoverSource(t.id, 'D:\\notes\\t99.md')).toBe(true)
  })
})

describe('#299 hover.target.resolve：会话守卫与结果回包路由', () => {
  /** 装配一个带可观测解析端口的面板（端口可整体缺省——b 例） */
  const attach = (
    s: ReturnType<typeof setup>,
    port?: { resolveHoverTarget?: PanelPort['resolveHoverTarget'] },
  ) => {
    const out: HostToWebview[] = []
    const id = s.session.attachPanel({
      send: (m) => out.push(m),
      ...(port?.resolveHoverTarget ? { resolveHoverTarget: port.resolveHoverTarget } : {}),
    })
    return { out, id }
  }

  it('未 ready 或 docUri 不匹配：静默丢弃——无回包且解析端口零调用', async () => {
    const s = setup()
    let portCalls = 0
    const { out, id } = attach(s, {
      resolveHoverTarget: (_payload, report) => {
        portCalls++
        report({ ok: true, relPath: 'b.md', anchor: '' })
      },
    })
    // 未 ready：不发 ready 直接解析请求
    await s.session.handleWebviewMessage(
      { kind: 'hover.target.resolve', sessionId: id, docUri: DOC_URI, reqId: 1, target: 'B' }, id)
    expect(portCalls).toBe(0)
    expect(out).toEqual([])
    // ready 后 docUri 不匹配：同样静默
    await s.session.handleWebviewMessage({ kind: 'ready' }, id)
    await s.session.handleWebviewMessage(
      { kind: 'hover.target.resolve', sessionId: id, docUri: 'file:///other/x.md', reqId: 2, target: 'B' }, id)
    expect(portCalls).toBe(0)
    expect(out.filter((m) => m.kind === 'hover.target.resolved')).toEqual([])
    s.session.dispose()
  })

  it('解析端口缺失：回 ok:false 配对 reqId——防 webview inflight 悬挂的唯一保障', async () => {
    const s = setup()
    const { out, id } = attach(s) // 不注入 resolveHoverTarget
    await s.session.handleWebviewMessage({ kind: 'ready' }, id)
    await s.session.handleWebviewMessage(
      { kind: 'hover.target.resolve', sessionId: id, docUri: DOC_URI, reqId: 7, target: 'B' }, id)
    // 旧宿主/未注入端口的降级面：请求方（targetTip inflight 登记）必须
    // 收到否定回包，否则解析请求永久悬挂（无超时重发机制）
    expect(out.filter((m) => m.kind === 'hover.target.resolved')).toEqual([
      { kind: 'hover.target.resolved', reqId: 7, ok: false },
    ])
    s.session.dispose()
  })

  it('解析回调到达前会话已 dispose 或面板已注销：结果丢弃不回发', async () => {
    const s = setup()
    const reports: Array<(result: { ok: true; relPath: string; anchor?: string }) => void> = []
    const { out, id } = attach(s, {
      resolveHoverTarget: (_payload, report) => {
        reports.push(report as typeof reports[number])
      },
    })
    await s.session.handleWebviewMessage({ kind: 'ready' }, id)
    // 在途请求 1：回调持有（模拟解析进行中），随后整会话销毁
    await s.session.handleWebviewMessage(
      { kind: 'hover.target.resolve', sessionId: id, docUri: DOC_URI, reqId: 1, target: 'B' }, id)
    expect(reports.length).toBe(1)
    s.session.dispose()
    reports[0]({ ok: true, relPath: 'b.md', anchor: '' })
    expect(out.filter((m) => m.kind === 'hover.target.resolved')).toEqual([])
    // 在途请求 2：新会话上面板注销（detach）后回调到达——同守卫丢弃
    const s2 = setup()
    const reports2: Array<(result: { ok: true; relPath: string; anchor?: string }) => void> = []
    const p2 = attach(s2, {
      resolveHoverTarget: (_payload, report) => {
        reports2.push(report as typeof reports2[number])
      },
    })
    await s2.session.handleWebviewMessage({ kind: 'ready' }, p2.id)
    await s2.session.handleWebviewMessage(
      { kind: 'hover.target.resolve', sessionId: p2.id, docUri: DOC_URI, reqId: 2, target: 'B' }, p2.id)
    s2.session.detachPanel(p2.id)
    reports2[0]({ ok: true, relPath: 'b.md' })
    expect(p2.out.filter((m) => m.kind === 'hover.target.resolved')).toEqual([])
    s2.session.dispose()
  })

  it('端口解析成功：结果回发来源面板（relPath + 源码形态锚点，reqId 配对）', async () => {
    const s = setup()
    const { out, id } = attach(s, {
      resolveHoverTarget: (payload, report) => {
        report(payload.target === 'B'
          ? { ok: true, relPath: 'sub/b.md', anchor: '#标题' }
          : { ok: false })
      },
    })
    await s.session.handleWebviewMessage({ kind: 'ready' }, id)
    await s.session.handleWebviewMessage(
      { kind: 'hover.target.resolve', sessionId: id, docUri: DOC_URI, reqId: 3, target: 'B' }, id)
    await s.session.handleWebviewMessage(
      { kind: 'hover.target.resolve', sessionId: id, docUri: DOC_URI, reqId: 4, target: '坏' }, id)
    expect(out.filter((m) => m.kind === 'hover.target.resolved')).toEqual([
      { kind: 'hover.target.resolved', reqId: 3, ok: true, relPath: 'sub/b.md', anchor: '#标题' },
      { kind: 'hover.target.resolved', reqId: 4, ok: false },
    ])
    s.session.dispose()
  })
})

describe('P2-03 全文可达：循环身份、刷新宽容与全文计费（#280）', () => {
  const aPath = 'D:\\notes\\a.md'
  const bPath = 'D:\\notes\\b.md'
  /** B 正文：顶部一个指向 A#某标题 的嵌入（锚定区间外的祖先回指） */
  const bText = '![[A#某标题]]\n正文'

  function setupHost(overrides?: {
    readHoverTarget?: PanelPort['readHoverTarget']
    getEmbedDepthLimit?: () => number
  }) {
    const doc = new FakeDoc('![[B#章节]]')
    const session = new DocumentSession(doc, {
      docUri: DOC_URI,
      rootFsPath: aPath,
      isWindowsHost: true,
      getEmbedDepthLimit: overrides?.getEmbedDepthLimit,
    })
    const out: HostToWebview[] = []
    const reads: Array<{ target: string; anchorOptional?: boolean; verifiedSource?: string }> = []
    const id = session.attachPanel({
      send: (m) => out.push(m),
      readHoverSource: async (fsPath) => fsPath === bPath ? { version: 1, text: bText } : null,
      readHoverTarget: overrides?.readHoverTarget ?? ((payload, report) => {
        reads.push({
          target: payload.target,
          anchorOptional: payload.anchorOptional,
          verifiedSource: payload.verifiedSource?.fsPath,
        })
        if (payload.target === 'B#章节') {
          report(mdReadOutcome(bPath, 'b.md', bText, 1,
            { start: bText.indexOf('正文'), end: bText.length }, { kind: 'heading', anchor: '章节' }))
          return
        }
        if (payload.target === 'A#某标题' || payload.target === 'A') {
          report(mdReadOutcome(aPath, 'a.md', doc.getText()))
          return
        }
        report({ ok: false, reason: 'not-found' })
      }),
    })
    const last = () => out.at(-1) as Extract<HostToWebview, { kind: 'hover.result' }>
    return { doc, session, out, id, reads, last }
  }

  /** 先把根 B 卡片（heading 引用）送达并固定租约，返回首个成功回包 */
  async function deliverRootB(h: ReturnType<typeof setupHost>) {
    await h.session.handleWebviewMessage({ kind: 'ready' }, h.id)
    await h.session.handleWebviewMessage({
      kind: 'hover.request', sessionId: h.id, docUri: DOC_URI,
      reqId: 1, instanceId: 'mount-b', occurrenceId: 'root-b',
      sourceStart: 0, sourceEnd: 9, target: 'B#章节', retainSource: true,
    }, h.id)
    const first = h.last()
    expect(first).toMatchObject({ ok: true })
    if (first.ok) {
      expect(h.session.retainHoverSource(h.id, bPath, 'root-b', first.sourceLeaseId)).toBe(true)
    }
    return first
  }

  it('祖先循环按规范目标文档身份判定：不同锚点不能绕过（A→B#章节→A#某标题 截断）', async () => {
    const h = setupHost()
    await deliverRootB(h)
    const at = bText.indexOf('![[A#某标题]]')
    await h.session.handleWebviewMessage({
      kind: 'hover.request', sessionId: h.id, docUri: DOC_URI,
      reqId: 2, instanceId: 'mount-a', occurrenceId: 'child-a',
      sourceStart: at, sourceEnd: at + '![[A#某标题]]'.length, target: 'A#某标题', retainSource: true,
      source: { parentInstanceId: 'root-b', sourceDocUri: bPath },
    }, h.id)
    expect(h.last()).toMatchObject({ ok: false, reason: 'cycle' })
  })

  it('同目标兄弟实例合法：两个 B 卡片 occurrence 并存均成功', async () => {
    const h = setupHost()
    await h.session.handleWebviewMessage({ kind: 'ready' }, h.id)
    for (const [reqId, occurrence] of [[1, 'root-b'], [2, 'root-b2']] as const) {
      await h.session.handleWebviewMessage({
        kind: 'hover.request', sessionId: h.id, docUri: DOC_URI,
        reqId, instanceId: `mount-${occurrence}`, occurrenceId: occurrence,
        sourceStart: 0, sourceEnd: 9, target: 'B#章节', retainSource: true,
      }, h.id)
      expect(h.last()).toMatchObject({ ok: true, instanceId: `mount-${occurrence}` })
    }
  })

  it('第一跳自文档引用（页内锚点/自嵌）合法打开：循环判定只作用于链上子引用', async () => {
    const h = setupHost()
    await h.session.handleWebviewMessage({ kind: 'ready' }, h.id)
    // 目标 = 根面板文档自身（页内锚点语义——替身对 'A#某标题' 返回根文档
    // aPath）：成功打开，不判 cycle
    await h.session.handleWebviewMessage({
      kind: 'hover.request', sessionId: h.id, docUri: DOC_URI,
      reqId: 1, instanceId: 'mount-self', occurrenceId: 'self-occ',
      sourceStart: 0, sourceEnd: 9, target: 'A#某标题', retainSource: true,
    }, h.id)
    const self = h.last()
    expect(self.ok, '页内锚点/自文档引用（目标即根面板文档）合法打开').toBe(true)
    if (self.ok) {
      // 其 grant.path 含根 A——内容中的再引用在链上按文档身份截断
      expect(self.expansionPath?.length).toBeGreaterThanOrEqual(1)
    }
    h.session.dispose()
  })

  it('锚定区间外的合法子引用放行：来源守卫以直接来源全文为界（伪造来源仍拒绝）', async () => {
    // B 正文：顶部一个指向 D 的嵌入（位于 B 初始锚定区间之外）
    const cText = '![[D]]\n正文'
    const doc = new FakeDoc('![[B#章节]]')
    const session = new DocumentSession(doc, {
      docUri: DOC_URI, rootFsPath: aPath, isWindowsHost: true,
    })
    const out: HostToWebview[] = []
    const id = session.attachPanel({
      send: (m) => out.push(m),
      readHoverSource: async (fsPath) => fsPath === bPath ? { version: 1, text: cText } : null,
      readHoverTarget: (payload, report) => {
        if (payload.target === 'B#章节') {
          // 锚定定位区间只覆盖「正文」段（子引用位于其外）
          report(mdReadOutcome(bPath, 'b.md', cText, 1,
            { start: cText.indexOf('正文'), end: cText.length }, { kind: 'heading', anchor: '章节' }))
        } else if (payload.target === 'D') {
          report(mdReadOutcome('D:\\notes\\d.md', 'd.md', 'D 全文', 1, { start: 0, end: 5 }))
        } else {
          report({ ok: false, reason: 'not-found' })
        }
      },
    })
    await session.handleWebviewMessage({ kind: 'ready' }, id)
    await session.handleWebviewMessage({
      kind: 'hover.request', sessionId: id, docUri: DOC_URI,
      reqId: 1, instanceId: 'mount-b', occurrenceId: 'root-b',
      sourceStart: 0, sourceEnd: 9, target: 'B#章节', retainSource: true,
    }, id)
    const first = out.at(-1) as Extract<HostToWebview, { kind: 'hover.result'; ok: true }>
    expect(first).toMatchObject({ ok: true })
    expect(session.retainHoverSource(id, bPath, 'root-b', first.sourceLeaseId)).toBe(true)
    // D 的 occurrence 在 B 锚定区间之外（顶部）——P2-03 起合法（先红）
    const at = cText.indexOf('![[D]]')
    await session.handleWebviewMessage({
      kind: 'hover.request', sessionId: id, docUri: DOC_URI,
      reqId: 2, instanceId: 'mount-d', occurrenceId: 'child-d',
      sourceStart: at, sourceEnd: at + '![[D]]'.length, target: 'D',
      source: { parentInstanceId: 'root-b', sourceDocUri: bPath },
    }, id)
    expect(out.at(-1)).toMatchObject({ ok: true })
    // 伪造原文（occurrence 对不上 inner）仍拒绝
    await session.handleWebviewMessage({
      kind: 'hover.request', sessionId: id, docUri: DOC_URI,
      reqId: 3, instanceId: 'mount-d2', occurrenceId: 'child-d2',
      sourceStart: at, sourceEnd: at + '![[D]]'.length, target: '伪造成别的',
      source: { parentInstanceId: 'root-b', sourceDocUri: bPath },
    }, id)
    expect(out.at(-1)).toMatchObject({ ok: false, reason: 'source-expired' })
    session.dispose()
  })

  it('anchorOptional 刷新宽容：宿主端口透传，且与严格读取的缓存互不串台', async () => {
    let anchorHit = false
    const reads2: Array<{ target: string; anchorOptional?: boolean }> = []
    const headingText = '# 存在的标题\n\n正文\n'
    const h = setupHost({
      readHoverTarget: (payload, report) => {
        reads2.push({ target: payload.target, anchorOptional: payload.anchorOptional })
        if (payload.target === 'T#标题') {
          if (anchorHit) {
            report(mdReadOutcome('D:\\notes\\t.md', 't.md', headingText, 2, undefined,
              { kind: 'heading', anchor: '标题' }))
          } else {
            report({ ok: false, reason: 'anchor-missing', anchor: '标题' })
          }
        }
      },
    })
    await h.session.handleWebviewMessage({ kind: 'ready' }, h.id)
    // 严格首开：锚点缺失 → anchor-missing（失败不缓存）
    await h.session.handleWebviewMessage({
      kind: 'hover.request', sessionId: h.id, docUri: DOC_URI,
      reqId: 1, instanceId: 'i1', occurrenceId: 'o1',
      sourceStart: 0, sourceEnd: 5, target: 'T#标题',
    }, h.id)
    expect(h.last()).toMatchObject({ ok: false, reason: 'anchor-missing' })
    // 刷新重载（anchorOptional）：端口透传且锚点此时命中 → 成功并缓存
    anchorHit = true
    await h.session.handleWebviewMessage({
      kind: 'hover.request', sessionId: h.id, docUri: DOC_URI,
      reqId: 2, instanceId: 'i1', occurrenceId: 'o1',
      sourceStart: 0, sourceEnd: 5, target: 'T#标题', anchorOptional: true,
    }, h.id)
    expect(h.last()).toMatchObject({ ok: true })
    expect(reads2.some((r) => r.anchorOptional === true), 'anchorOptional 透传到读取端口').toBe(true)
    // 严格重开：不得命中宽容成功缓存（锚点又缺失 → 再验证 → anchor-missing）
    anchorHit = false
    await h.session.handleWebviewMessage({
      kind: 'hover.request', sessionId: h.id, docUri: DOC_URI,
      reqId: 3, instanceId: 'i2', occurrenceId: 'o2',
      sourceStart: 0, sourceEnd: 5, target: 'T#标题',
    }, h.id)
    expect(h.last(), '严格重开不被宽容缓存污染').toMatchObject({ ok: false, reason: 'anchor-missing' })
  })

  it('目标按全文计费：heading 引用的大全文不能按旧局部预算通过', async () => {
    const bigText = `${'x'.repeat(600_000)}\n## 章节\n${'y'.repeat(600_000)}\n`
    const h = setupHost({
      getEmbedDepthLimit: () => 3,
      readHoverTarget: (_payload, report) => {
        report(mdReadOutcome('D:\\notes\\big.md', 'big.md', bigText, 1,
          { start: bigText.indexOf('## 章节'), end: bigText.length }, { kind: 'heading', anchor: '章节' }))
      },
    })
    await h.session.handleWebviewMessage({ kind: 'ready' }, h.id)
    await h.session.handleWebviewMessage({
      kind: 'hover.request', sessionId: h.id, docUri: DOC_URI,
      reqId: 1, instanceId: 'i-big', occurrenceId: 'o-big',
      sourceStart: 0, sourceEnd: 5, target: 'big#章节', retainSource: true,
    }, h.id)
    // 全文 1.2M 字符 ≈ 2.4 MiB：超单树 2 MiB 上界 → budget 拒绝（非成功）
    expect(h.last()).toMatchObject({ ok: false, reason: 'budget' })
  })
})


// ---- P2-13（#290）父标签关闭交接的会话支撑面 ----
// settleEdits：在途编辑排空等待面——resolve = 调用时刻已入队的全部编辑任务
// 执行完（写回照常完成，P2-01 §7 在途验证的会话侧保证）。父面板 onDidDispose
// 的交接流程在 detach 虚拟面板前调用：settle 之后的未确认输入才是真正未写入
// B 的（暂停快照/组合期），dirty 判定也因此取到在途完成后的最新状态。
describe('P2-13 settleEdits：在途编辑排空等待面', () => {
  it('settle resolve 时已入队的写入已落权威文档（ack 已发）', async () => {
    const s = setup('# 标题\n')
    const id = s.attach()
    await readyPanel(s, id)
    await s.send(id, {
      kind: 'edit.request', sessionId: id, docUri: DOC_URI, seq: 1,
      baseVersion: s.doc.version, changes: [{ offset: 4, length: 0, text: '正文' }],
    } as WebviewToHost)
    await s.session.settleEdits()
    expect(s.doc.getText()).toBe('# 标题正文\n')
    expect(s.sent.get(id)!.some((m) => m.kind === 'edit.ack')).toBe(true)
  })

  it('在途挂起期间 settle 不 resolve；放行后随写入完成 resolve', async () => {
    const s = setup('# 标题\n')
    const id = s.attach()
    await readyPanel(s, id)
    // 可放行的在途闸门（holdNextApply 不可中途放行——其语义是永不完成，
    // 本例要验证的是「settle 等待真实在途」而非永久挂起）
    const origApply = s.doc.applyChanges.bind(s.doc)
    let releaseGate: (() => void) | undefined
    s.doc.applyChanges = async (changes) => {
      await new Promise<void>((resolve) => { releaseGate = resolve })
      return origApply(changes)
    }
    // 发送不 await（任务挂在闸门上；send 的返回即任务 promise）
    const task = s.send(id, {
      kind: 'edit.request', sessionId: id, docUri: DOC_URI, seq: 2,
      baseVersion: s.doc.version, changes: [{ offset: 4, length: 0, text: '挂起' }],
    } as WebviewToHost)
    await new Promise((r) => setTimeout(r, 50)) // 等闸门挂上
    let settled = false
    const settlePromise = s.session.settleEdits().then(() => {
      settled = true
    })
    await new Promise((r) => setTimeout(r, 50))
    expect(settled, '在途未完成时 settle 不得提前 resolve').toBe(false)
    releaseGate!()
    await task
    await settlePromise
    expect(s.doc.getText()).toBe('# 标题挂起\n')
  })

  it('settle 不受暂停面板的既有快照影响（queue 空即 resolve——交接后续走 detach 通知）', async () => {
    const s = setup('# 标题\n')
    const id = s.attach()
    await readyPanel(s, id)
    // 制造暂停：apply 失败 → 输入留存 conflictFragments（queue 仍会排空）
    s.doc.applyResult = false
    await s.send(id, {
      kind: 'edit.request', sessionId: id, docUri: DOC_URI, seq: 3,
      baseVersion: s.doc.version, changes: [{ offset: 0, length: 0, text: '失败' }],
    } as WebviewToHost)
    await s.session.settleEdits()
    const state = s.session.getConflictState(id)
    expect(state?.suspended).toBe(true)
    expect(state?.fragments.join('')).toContain('失败')
  })
})

// detachPanel 通知的来源标记：引用编辑端口（虚拟面板）与根面板的关闭残留
// 输入走不同呈现——P2-13 只对前者提供三项当次选择（对比并解决/放弃当前
// 版本/取消），后者维持既有「复制取回」通知。
describe('P2-13 panel-closed-with-input 通知的 fromRefPort 标记', () => {
  it('虚拟面板（refOrigin）的关闭残留通知携带 fromRefPort: true', async () => {
    const notices: SessionNotice[] = []
    const s = setup('# B\n', { onNotice: (n) => notices.push(n) })
    const id = s.session.attachPanel({ send: () => undefined }, { refOrigin: { docUri: 'file:///d%3A/notes/a.md' } })
    // 制造未确认输入：组合期挂起（conflict.report 携 compositionPending 快照，
    // 快照与权威全文不等即「关闭时仍有未写入输入」）
    await s.session.handleWebviewMessage({ kind: 'ready' }, id)
    await s.send(id, {
      kind: 'conflict.report', sessionId: id, docUri: DOC_URI,
      version: 1, revision: 1, text: '# B\n输入', compositionPending: true,
    } as WebviewToHost)
    s.session.detachPanel(id)
    const notice = notices.find((n) => n.type === 'panel-closed-with-input')
    expect(notice).toBeDefined()
    expect(notice && notice.type === 'panel-closed-with-input' && notice.fromRefPort).toBe(true)
  })

  it('根面板（无 refOrigin）的关闭残留通知不带 fromRefPort（维持既有呈现）', async () => {
    const notices: SessionNotice[] = []
    const s = setup('# A\n', { onNotice: (n) => notices.push(n) })
    const id = s.session.attachPanel({ send: () => undefined })
    await s.session.handleWebviewMessage({ kind: 'ready' }, id)
    await s.send(id, {
      kind: 'conflict.report', sessionId: id, docUri: DOC_URI,
      version: 1, revision: 1, text: '# A\n输入', compositionPending: true,
    } as WebviewToHost)
    s.session.detachPanel(id)
    const notice = notices.find((n) => n.type === 'panel-closed-with-input')
    expect(notice).toBeDefined()
    expect(notice && notice.type === 'panel-closed-with-input' && notice.fromRefPort).toBeUndefined()
  })
})

// T03（#623）选区导出：宿主 → webview 的选区请求往返（requestId 对账，
// locateAndWait 同模式——挂起意图 + 超时兜底 + 面板失联即 undefined）。
describe('T03 选区请求往返（pdfExport.selection.request / report）', () => {
  it('就绪面板：请求出站带 requestId，回报对账后解析选区', async () => {
    const s = setup('abcd')
    const id = s.attach()
    await readyPanel(s, id)
    const pending = s.session.requestSelection(id, 2000)
    const req = s.sent.get(id)!.at(-1)!
    expect(req.kind).toBe('pdfExport.selection.request')
    expect(typeof (req as { requestId: number }).requestId).toBe('number')
    await s.send(id, {
      kind: 'pdfExport.selection.report',
      requestId: (req as { requestId: number }).requestId,
      viewMode: 'live',
      ranges: [{ from: 1, to: 3 }],
    })
    expect(await pending).toEqual({ viewMode: 'live', ranges: [{ from: 1, to: 3 }] })
  })

  it('超时无回报解析 undefined（不悬挂）；新请求可再发起', async () => {
    const s = setup('abcd')
    const id = s.attach()
    await readyPanel(s, id)
    const first = s.session.requestSelection(id, 30)
    expect(await first).toBeUndefined()
    // 第二次请求正常往返（挂起意图被超时终结，不吞后续请求）
    const second = s.session.requestSelection(id, 2000)
    const req = s.sent.get(id)!.at(-1) as { requestId: number }
    await s.send(id, { kind: 'pdfExport.selection.report', requestId: req.requestId, viewMode: 'live', ranges: [] })
    expect(await second).toEqual({ viewMode: 'live', ranges: [] })
  })

  it('未就绪面板立即返回 undefined（不出站请求）', async () => {
    const s = setup('abcd')
    const id = s.attach()
    const before = s.sent.get(id)!.length
    expect(await s.session.requestSelection(id, 100)).toBeUndefined()
    expect(s.sent.get(id)!.length).toBe(before)
  })

  it('迟到/错配 requestId 的回报不解析挂起意图（陈旧回报丢弃）', async () => {
    const s = setup('abcd')
    const id = s.attach()
    await readyPanel(s, id)
    const pending = s.session.requestSelection(id, 5000)
    const req = s.sent.get(id)!.at(-1) as { requestId: number }
    await s.send(id, { kind: 'pdfExport.selection.report', requestId: req.requestId + 999, viewMode: 'live', ranges: [{ from: 0, to: 2 }] })
    // 正确 requestId 到达才解析
    await s.send(id, { kind: 'pdfExport.selection.report', requestId: req.requestId, viewMode: 'reading', ranges: [] })
    expect(await pending).toEqual({ viewMode: 'reading', ranges: [] })
  })

  it('面板失联（detach）终结挂起意图为 undefined', async () => {
    const s = setup('abcd')
    const id = s.attach()
    await readyPanel(s, id)
    const pending = s.session.requestSelection(id, 5000)
    s.session.detachPanel(id)
    expect(await pending).toBeUndefined()
  })
})

describe('顶栏导出菜单：通用 Markdown 分派', () => {
  it('就绪面板与暂停态面板均转发到 port.exportMarkdown', async () => {
    const doc = new FakeDoc('# note')
    const session = new DocumentSession(doc, { docUri: DOC_URI })
    const calls: string[] = []
    const id = session.attachPanel({
      send: () => undefined,
      exportMarkdown: scope => { calls.push(scope) },
    })
    await session.handleWebviewMessage({ kind: 'ready' }, id)
    await session.handleWebviewMessage({ kind: 'markdownExport.currentDocument' }, id)
    await session.handleWebviewMessage({ kind: 'markdownExport.folder' }, id)
    expect(calls).toEqual(['currentDocument', 'folder'])

    await session.handleDocChanged([], 2)
    await session.handleWebviewMessage({ kind: 'markdownExport.workspace' }, id)
    await session.handleWebviewMessage({ kind: 'markdownExport.folder' }, id)
    expect(calls).toEqual(['currentDocument', 'folder', 'workspace', 'folder'])
  })
})

describe('链接前置图标宿主消息路由（linkIcon.web/local）', () => {
  const B_PATH = 'D:\\notes\\B.md'

  it('web.resolve：会话守卫（ready/docUri）、端口缺失回 ok:false、成功/失败回包 reqId 配对', async () => {
    const s = setup('abc')
    const out: HostToWebview[] = []
    let portCalls = 0
    const receivedPayloads: Array<{ url: string; theme?: 'light' | 'dark' }> = []
    let reportRef: ((result: { ok: true; iconSrc: string } | { ok: false }) => void) | undefined
    const id = s.session.attachPanel({
      send: (m) => out.push(m),
      fetchSiteIcon: (payload, report) => {
        portCalls++
        receivedPayloads.push(payload)
        reportRef = report
      },
    })
    // 未 ready：静默丢弃
    await s.send(id, { kind: 'linkIcon.web.resolve', sessionId: id, docUri: DOC_URI, reqId: 1, url: 'https://example.com' })
    expect(portCalls).toBe(0)
    expect(out).toEqual([])
    await s.send(id, { kind: 'ready' })
    // docUri 不匹配：静默丢弃
    await s.send(id, { kind: 'linkIcon.web.resolve', sessionId: id, docUri: 'file:///other/x.md', reqId: 2, url: 'https://example.com' })
    expect(portCalls).toBe(0)
    await s.send(id, { kind: 'linkIcon.web.resolve', sessionId: id, docUri: DOC_URI, reqId: 3, url: 'https://example.com', theme: 'dark' })
    expect(portCalls).toBe(1)
    expect(receivedPayloads[0]).toEqual({ url: 'https://example.com', theme: 'dark' })
    const iconSrc = 'data:image/svg+xml;base64,PHN2Zy8+'
    reportRef!({ ok: true, iconSrc })
    expect(out.at(-1)).toEqual({ kind: 'linkIcon.web.result', reqId: 3, ok: true, iconSrc })
    await s.send(id, { kind: 'linkIcon.web.resolve', sessionId: id, docUri: DOC_URI, reqId: 4, url: 'https://other.test' })
    reportRef!({ ok: false })
    expect(out.at(-1)).toEqual({ kind: 'linkIcon.web.result', reqId: 4, ok: false })
    // 端口缺失：回 ok:false 防 webview 在途悬挂
    const s2 = setup('abc')
    const id2 = s2.attach()
    await readyPanel(s2, id2)
    await s2.send(id2, { kind: 'linkIcon.web.resolve', sessionId: id2, docUri: DOC_URI, reqId: 5, url: 'https://example.com' })
    expect(s2.sent.get(id2)!.at(-1)).toEqual({ kind: 'linkIcon.web.result', reqId: 5, ok: false })
    s.session.dispose()
    s2.session.dispose()
  })

  it('web.resolve：回调到达前面板注销/会话销毁则结果丢弃', async () => {
    const s = setup('abc')
    const out: HostToWebview[] = []
    let reportRef: ((result: { ok: true; iconSrc: string } | { ok: false }) => void) | undefined
    const id = s.session.attachPanel({
      send: (m) => out.push(m),
      fetchSiteIcon: (_payload, report) => { reportRef = report },
    })
    await s.send(id, { kind: 'ready' })
    await s.send(id, { kind: 'linkIcon.web.resolve', sessionId: id, docUri: DOC_URI, reqId: 1, url: 'https://example.com' })
    s.session.detachPanel(id)
    reportRef!({ ok: true, iconSrc: 'data:image/svg+xml;base64,PHN2Zy8+' })
    expect(out.filter((m) => m.kind === 'linkIcon.web.result')).toEqual([])
    s.session.dispose()
  })

  it('local.resolve：sourceDocUri 须为已送达悬停来源；匹配透传并回 targetKind/name', async () => {
    const s = setup('abc')
    const out: HostToWebview[] = []
    const calls: Array<{ href: string; wikilink?: boolean; sourceDocUri?: string }> = []
    const id = s.session.attachPanel({
      send: (m) => out.push(m),
      resolveLinkIconLocal: (payload, report) => {
        calls.push(payload)
        report({ ok: true, targetKind: 'dir', name: '第二关' })
      },
    })
    await s.send(id, { kind: 'ready' })
    // 未授权源：静默丢弃（不触达端口、不回包）
    await s.send(id, {
      kind: 'linkIcon.local.resolve', sessionId: id, docUri: DOC_URI, reqId: 1,
      href: '第二关', sourceDocUri: B_PATH,
    })
    expect(calls).toEqual([])
    expect(out.filter((m) => m.kind === 'linkIcon.local.result')).toEqual([])
    // 记录来源后放行（悬停结果送达后的来源集合）
    const panel = (s.session as unknown as {
      panels: Map<string, { hoverSourceFsPaths: Set<string> }>
    }).panels.get(id)!
    panel.hoverSourceFsPaths.add(B_PATH)
    await s.send(id, {
      kind: 'linkIcon.local.resolve', sessionId: id, docUri: DOC_URI, reqId: 2,
      href: '第二关', wikilink: true, sourceDocUri: B_PATH,
    })
    expect(calls).toEqual([{ href: '第二关', wikilink: true, sourceDocUri: B_PATH }])
    expect(out.at(-1)).toEqual({
      kind: 'linkIcon.local.result', reqId: 2, ok: true, targetKind: 'dir', name: '第二关',
    })
    // 主文档（无 sourceDocUri）不要求来源集合
    await s.send(id, {
      kind: 'linkIcon.local.resolve', sessionId: id, docUri: DOC_URI, reqId: 3, href: '第二关',
    })
    expect(calls.at(-1)).toEqual({ href: '第二关' })
    expect(out.at(-1)).toEqual({
      kind: 'linkIcon.local.result', reqId: 3, ok: true, targetKind: 'dir', name: '第二关',
    })
    // 端口缺失：回 ok:false
    const s2 = setup('abc')
    const id2 = s2.attach()
    await readyPanel(s2, id2)
    const out2 = s2.sent.get(id2)!
    await s2.send(id2, {
      kind: 'linkIcon.local.resolve', sessionId: id2, docUri: DOC_URI, reqId: 4, href: '第二关',
    })
    expect(out2.at(-1)).toEqual({ kind: 'linkIcon.local.result', reqId: 4, ok: false })
    s.session.dispose()
    s2.session.dispose()
  })
})
