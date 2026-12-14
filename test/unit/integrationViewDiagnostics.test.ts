import { expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import ts from 'typescript'

const source = ts.createSourceFile('cases.ts', readFileSync('test/integration/suite/cases.ts', 'utf8'),
  ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)

it('视图等待超时保留最后一帧图表与弹窗探针（#446 条目12）', async () => {
  const declaration = source.statements.find(node =>
    ts.isFunctionDeclaration(node) && node.name?.text === 'waitViewState')!
  const code = ts.transpile(`${declaration.getText(source)}; return waitViewState;`,
    { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None })
  const states = [
    { viewMode: 'live', selectionOffset: 0, liveMermaidCount: 2,
      paint: { mermaid: { rendered: 0, error: 0, count: 2 }, graphic: { frames: 2, overlay: false } } },
    { viewMode: 'live', selectionOffset: 256, liveMermaidCount: 5, readingMermaidCount: 0,
      tableGrid: { visibleRows: 3, rowHandles: 3 },
      paint: { mermaid: { rendered: 4, error: 1, count: 5 },
        table: { regionCellCount: 0, rowOutlineWidth: null },
        docStyle: { mainRules: 3, readingParagraphColor: null, readingHeadingColor: null },
        graphic: { frames: 5, editButtons: 5, popupButtons: 5, overlay: true, overlaySvg: false } } },
  ]
  let index = 0
  const wait = new Function('vscode', 'CMD', 'wsUri', 'poll', code)(
    { commands: { executeCommand: async () => states[index++] } }, { viewState: 'probe' },
    () => ({ toString: () => 'fixture:mermaid.md' }),
    async (_label: string, sample: () => Promise<unknown>) => {
      await sample()
      await sample()
      throw new Error('等待超时：视图状态 mermaid.md')
    },
  )
  const error = await wait('mermaid.md', () => false).catch((failure: Error) => failure)
  expect(error).toBeInstanceOf(Error)
  expect(error.message).toContain('等待超时：视图状态 mermaid.md')
  const observed = JSON.parse(error.message.split('最后观测：')[1])
  expect(observed).toMatchObject({ viewMode: 'live', selectionOffset: 256,
    liveMermaidCount: 5, readingMermaidCount: 0,
    tableGrid: { visibleRows: 3, rowHandles: 3 },
    table: { regionCellCount: 0, rowOutlineWidth: null },
    mermaid: { rendered: 4, error: 1, count: 5 },
    docStyle: { mainRules: 3, readingParagraphColor: null, readingHeadingColor: null },
    graphic: { frames: 5, editButtons: 5, popupButtons: 5, overlay: true, overlaySvg: false } })
})

it('jieba 端到端不复用前项遗留的 LF 空标签，仍执行真实下载入口与生效检查', async () => {
  let body: ts.Expression | undefined
  const visit = (node: ts.Node): void => {
    if (ts.isArrayLiteralExpression(node) && node.elements.length === 2 && ts.isStringLiteral(node.elements[0]!) &&
        node.elements[0].text.startsWith('jieba 端到端：')) body = node.elements[1] as ts.Expression
    ts.forEachChild(node, visit)
  }
  visit(source)
  expect(body).toBeDefined()
  const code = ts.transpile(`return (${body!.getText(source)})();`, { target: ts.ScriptTarget.ES2022 })
  const run = new Function('openWithEditor', 'waitSessionReady', 'waitViewState', 'tabsOf', 'wsUri', 'vscode', 'CMD', 'poll', 'assert', 'checkJiebaMigration', code)
  let opened: string | undefined
  let engine = 'builtin'
  let downloadSource = 'jsdelivr'
  const attempts: string[] = []
  let installed = false
  let notice: { kind: string; detail?: string } | null = null
  await run(async (file: string) => { opened = file }, async (file: string) => {
    if (file === 'lf.md') throw new Error('前一项留下了活动的 LF 标签，但没有会话')
    expect(file).toBe(opened)
  }, async (file: string, ready: (state: unknown) => boolean) => {
    expect(file).toBe(opened)
    const jiebaEngine = installed ? engine : 'builtin'
    expect(ready({ jiebaEngine, paint: { textVisible: true } })).toBe(true)
    if (notice?.kind === 'download-failed') {
      expect(ready({ jiebaEngine, paint: { textVisible: false } })).toBe(false)
    }
  }, (file: string, kind: string) => file === 'lf.md' && kind === 'vsidian' ? 1 : 0,
  (file: string) => ({ toString: () => `fixture:${file}` }), {
    commands: { executeCommand: async (command: string, value: Record<string, string>) => {
      if (command === 'session') return { found: false, panels: [] }
      if (command === 'status') return { installed, status: 'idle', notice }
      if (command === 'set') {
        // SettingsService.apply 只合并本次设置补丁，切换下载源不会重置引擎。
        engine = value['editor.wordSegmentEngine'] ?? engine
        downloadSource = value['editor.wordSegmentSource'] ?? downloadSource
      }
      if (command === 'settingsMessage') {
        expect(value).toEqual({ kind: 'wordSegment.download' })
        expect(engine).toBe('jieba')
        attempts.push(downloadSource)
        if (downloadSource === 'custom') {
          notice = { kind: 'download-failed', detail: 'invalid-custom-url' }
        } else {
          expect(downloadSource).toBe('jsdelivr')
          installed = true
          notice = { kind: 'downloaded' }
        }
      }
    } },
  }, { sessionState: 'session', getJiebaState: 'status', setSettings: 'set', injectSettingsPageMessage: 'settingsMessage' },
  async (_label: string, sample: () => Promise<unknown>) => expect(await sample()).toBeDefined(),
  (condition: unknown, message: string) => expect(condition, message).toBeTruthy(),
  (file: string) => expect(file).toBe(opened))
  expect(attempts).toEqual(['custom', 'jsdelivr', 'custom'])
  expect(installed).toBe(true)
  expect(engine).toBe('builtin')
  expect(downloadSource).toBe('jsdelivr')
})

it.each([true, false])('T03 候选先于退格写回时，等宿主正文恢复再提交外部编辑（接受=%s）', async accepted => {
  // 执行 T03 撤销之后的真实操作序列。初始正文与退格后相同，不能只等文本相等。
  const start = source.text.indexOf("await poll('撤销 | 恢复块占位文本'")
  const end = source.text.indexOf('const cleanup = new vscode.WorkspaceEdit()', start)
  expect(start).toBeGreaterThan(0)
  expect(end).toBeGreaterThan(start)
  const code = ts.transpile(`return (async () => { ${source.text.slice(start, end)} })();`, { target: ts.ScriptTarget.ES2022 })
  const run = new Function('vscode', 'CMD', 'uri', 'doc', 'afterCaret', 'typeText', 'pressKey', 'suggestPaint', 'poll', 'assert', code)
  const afterCaret = '来源正文\n[[同目录目标.md#^]]'
  const withX = '来源正文\n[[同目录目标.md#^x]]'
  let text = afterCaret
  const pending: string[] = []
  const submissions: string[] = []
  let visible = false
  const result = run({
    commands: { executeCommand: async () => {} },
    WorkspaceEdit: class { insert() {} }, Position: class {},
    workspace: { applyEdit: async () => {
      submissions.push(text)
      if (!accepted || pending.length) return false
      text = '外部改动 ' + text
      visible = false
      return true
    } },
  }, { postToPanel: 'post' }, 'fixture:source', { getText: () => text }, afterCaret,
  async () => { visible = true; pending.push(withX) },
  async () => { pending.push(afterCaret) },
  async () => visible ? { visible } : undefined,
  async (label: string, sample: () => unknown) => {
    for (;;) {
      const value = await sample()
      if (value !== undefined) return value
      if (!pending.length) throw new Error(`等待超时：${label}`)
      text = pending.shift()!
    }
  }, (condition: unknown, message: string) => { if (!condition) throw new Error(message) })
  if (accepted) await result
  else await expect(result).rejects.toThrow(/外部编辑被拒绝/)
  expect(submissions).toEqual([afterCaret])
  expect(pending).toEqual([])
})

it.each([
  { found: false, panels: [] },
  { found: true, panels: [{ sessionId: 'panel-1', ready: false, readyCount: 0 }] },
])('会话就绪超时区分空标签与未握手面板：found=$found', async state => {
  const declaration = source.statements.find(node =>
    ts.isFunctionDeclaration(node) && node.name?.text === 'waitSessionReady')!
  const code = ts.transpile(`${declaration.getText(source)}; return waitSessionReady;`, { target: ts.ScriptTarget.ES2022 })
  const wait = new Function('vscode', 'CMD', 'wsUri', 'poll', 'tabsOf', code)(
    { commands: { executeCommand: async () => state } }, { sessionState: 'probe' },
    () => ({ toString: () => 'fixture:jieba.md' }),
    async (label: string, sample: () => Promise<unknown>) => {
      expect(await sample()).toBeUndefined()
      throw new Error(`等待超时：${label}`)
    },
    (_file: string, kind: string) => kind === 'native' ? 0 : 1,
  )
  const error = await wait('jieba.md').catch((failure: Error) => failure)
  expect(error.message).toContain('等待超时：会话就绪 jieba.md；最后会话：')
  expect(JSON.parse(error.message.split('最后会话：')[1])).toEqual({ ...state, customTabs: 1, nativeTabs: 0 })
})
