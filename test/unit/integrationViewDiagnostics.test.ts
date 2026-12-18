import { expect, it } from 'vitest'
import { channel } from 'node:diagnostics_channel'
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

it.each([
  { label: 'jieba 端到端不复用前项遗留的 LF 空标签，仍执行真实下载入口与生效检查', networkFailure: false },
  { label: 'jieba 下载失败保留对应 CDN 的错误码，失败后撤销监听且不自动重试', networkFailure: true },
])('$label', async ({ networkFailure }) => {
  let body: ts.Expression | undefined
  const visit = (node: ts.Node): void => {
    if (ts.isArrayLiteralExpression(node) && node.elements.length === 2 && ts.isStringLiteral(node.elements[0]!) &&
        node.elements[0].text.startsWith('jieba 端到端：')) body = node.elements[1] as ts.Expression
    ts.forEachChild(node, visit)
  }
  visit(source)
  expect(body).toBeDefined()
  const code = ts.transpile(`return (${body!.getText(source)})();`, { target: ts.ScriptTarget.ES2022 })
  const run = new Function('openWithEditor', 'waitSessionReady', 'waitViewState', 'tabsOf', 'wsUri', 'vscode', 'CMD', 'poll', 'assert', 'checkJiebaMigration', 'channel', code)
  const errors = channel('vsidian.test.jieba')
  let opened: string | undefined
  let engine = 'builtin'
  let downloadSource = 'jsdelivr'
  const attempts: string[] = []
  let installed = false
  let notice: { kind: string; detail?: string } | null = null
  const result = run(async (file: string) => { opened = file }, async (file: string) => {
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
          expect(errors.hasSubscribers).toBe(true)
          if (networkFailure) {
            errors.publish({ request: { origin: 'https://cdn.jsdelivr.net' }, error: { code: 'UND_ERR_CONNECT_TIMEOUT' } })
            errors.publish({ request: { origin: 'https://other.test' }, error: { code: 'EOTHER' } })
            notice = { kind: 'download-failed', detail: 'fetch failed' }
          } else {
            installed = true
            notice = { kind: 'downloaded' }
          }
        }
      }
    } },
  }, { sessionState: 'session', getJiebaState: 'status', setSettings: 'set', injectSettingsPageMessage: 'settingsMessage' },
  async (_label: string, sample: () => Promise<unknown>) => expect(await sample()).toBeDefined(),
  (condition: unknown, message: string) => expect(condition, message).toBeTruthy(),
  (file: string) => expect(file).toBe(opened),
  (name: string) => {
    expect(name).toBe('undici:request:error')
    return errors
  })
  if (networkFailure) {
    await expect(result).rejects.toThrow(/fetch failed；网络错误码=UND_ERR_CONNECT_TIMEOUT/)
    expect(attempts).toEqual(['custom', 'jsdelivr'])
    expect(installed).toBe(false)
  } else {
    await result
    expect(attempts).toEqual(['custom', 'jsdelivr', 'custom'])
    expect(installed).toBe(true)
  }
  expect(errors.hasSubscribers).toBe(false)
  expect(engine).toBe('builtin')
  expect(downloadSource).toBe('jsdelivr')
})

it('T01 临时根退出工作区和索引后才删除，允许系统释放句柄，持续占用仍失败', async () => {
  const start = source.text.indexOf('let removalRequested = false', source.text.indexOf('const fixtureDir = await mkdtemp(`${wsDir}-wikilink-t01-'))
  const end = source.text.indexOf('\n      }', start)
  expect(start).toBeGreaterThan(0)
  expect(end).toBeGreaterThan(start)
  const code = ts.transpile(`return (async () => { ${source.text.slice(start, end)} })();`, { target: ts.ScriptTarget.ES2022 })
  const run = new Function('vscode', 'fixtureDir', 'normFsPath', 'indexState', 'poll', 'rm', code)
  const fixture = '/fixture'
  const root = { fsPath: fixture }
  let folders = [{ uri: root }]
  let indexed = true
  let requests = 0
  let removals = 0
  const result = run({ workspace: {
    get workspaceFolders() { return folders },
    updateWorkspaceFolders: (at: number, count: number) => {
      expect([at, count]).toEqual([0, 1])
      requests++
      return true
    },
  } }, fixture, (s: string) => s, () => ({ roots: indexed ? [root] : [] }),
  async (_label: string, sample: () => Promise<unknown>) => {
    expect(await sample()).toBeUndefined()
    expect(await sample()).toBeUndefined()
    folders = []
    expect(await sample()).toBeUndefined()
    indexed = false
    expect(await sample()).toBe(true)
  }, async (path: string, options: unknown) => {
    expect(indexed).toBe(false)
    expect(path).toBe(fixture)
    expect(options).toEqual({ recursive: true, force: true, maxRetries: 5, retryDelay: 150 })
    removals++
    throw new Error('EBUSY 持续占用')
  })
  await expect(result).rejects.toThrow('EBUSY 持续占用')
  expect(requests).toBe(1)
  expect(removals).toBe(1)
})

it('T15 在宿主正文同步且光标落位之后，才向真实 DOM 发送一次输入', async () => {
  const suite = readFileSync('test/integration/suite/addonT15Cases.ts', 'utf8')
  const start = suite.indexOf('async function typeAt(')
  const end = suite.indexOf('async function openEditorPanel', start)
  expect(start).toBeGreaterThan(0)
  expect(end).toBeGreaterThan(start)
  const code = ts.transpile(`${suite.slice(start, end)}; return typeAt`, { target: ts.ScriptTarget.ES2022 })
  const snapshots = [
    { text: '前', selectionOffset: 0, selectionHead: 0 },
    { text: '前\n', selectionOffset: 0, selectionHead: 0 },
    { text: '前\n', selectionOffset: 0, selectionHead: 2 },
    { text: '前\n', selectionOffset: 2, selectionHead: 2 },
  ]
  const sent: unknown[] = []
  const type = new Function('vscode', 'wsUri', 'docText', 'poll', code)({
    commands: { executeCommand: async (command: string, _uri: string, message: unknown) => {
      if (command.endsWith('requestViewState')) return { viewMode: 'live', ...snapshots.shift() }
      sent.push([snapshots.length, message])
    } },
  }, (name: string) => name, async () => '前\r\n', async (label: string, sample: () => Promise<unknown>) => {
    while (snapshots.length) if (await sample() !== undefined) return
    throw new Error(label)
  })
  await type('t15-input.md', 2, ':sm')
  expect(sent).toEqual([
    [2, { kind: 'table.test.crossSelect', anchor: 2, head: 2 }],
    [0, { kind: 'table.test.domType', text: ':sm' }],
  ])
})

it.each([
  ['跨段包裹', '第一键跨段包裹写回', 'once', '*包裹段甲*\n\n*包裹段乙*\n'],
  ['IME 补全', 'IME 提交补全写回权威文档', 'completed', '符号输入正文段（）\n'],
  ['IME 包裹', 'IME 定稿提交包裹重建写回权威文档', 'wrapped', '（包裹段甲）\n\n包裹段乙\n'],
  ['跨段 IME', '跨段 IME 包裹写回权威', 'wrapped', '（包裹段甲）\n\n（包裹段乙）\n'],
])('%s 正文先变、applyEdit 稍后回执时仍严格检查一笔写回', async (_scenario, label, variable, expected) => {
  const helper = source.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === 'waitForWriteReceipt')
  const labelAt = source.text.indexOf("'" + label)
  const start = source.text.lastIndexOf('\n', labelAt)
  const end = source.text.indexOf('\n', source.text.indexOf('实际 ${', labelAt))
  expect(start).toBeGreaterThan(0)
  expect(end).toBeGreaterThan(start)
  const text = `${helper?.getText(source) ?? ''}; return (async () => { ${source.text.slice(start, end)} })();`
  const code = ts.transpile(text, { target: ts.ScriptTarget.ES2022 })
  const run = new Function('vscode', 'CMD', 'uri', 'doc', 'poll', 'initial', 'assert', variable, code)
  const simulate = (count: number) => {
    let reads = 0
    return run({ commands: { executeCommand: async () => ({ appliedEdits: reads++ === 0 ? 4 : 4 + count }) } },
      { sessionState: 'session' }, 'file:///wrap', { getText: () => expected },
      async (label: string, sample: () => Promise<unknown>) => {
        for (let n = 0; n < 3; n++) {
          const value = await sample()
          if (value !== undefined) return value
        }
        throw new Error(label)
      }, { appliedEdits: 4 }, (ok: boolean, message: string) => { if (!ok) throw new Error(message) }, expected)
  }
  await simulate(1)
  await expect(simulate(2)).rejects.toThrow(/实际 2/)
  await expect(simulate(0)).rejects.toThrow()
})

it('#33 正文先到时，设置页只以首笔编辑回执为基线，仍拒绝漏写、多写和打开时写回', async () => {
  const helper = source.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === 'waitForWriteReceipt')!
  let body: ts.Expression | undefined
  const visit = (node: ts.Node): void => {
    if (ts.isArrayLiteralExpression(node) && node.elements.length === 2 && ts.isStringLiteral(node.elements[0]!) &&
        node.elements[0].text.startsWith('设置页：工具栏消息入口打开')) body = node.elements[1]
    ts.forEachChild(node, visit)
  }
  visit(source)
  const code = ts.transpile(`${helper.getText(source)}; return (${body!.getText(source)})();`, { target: ts.ScriptTarget.ES2022 })
  const run = new Function('vscode', 'CMD', 'wsUri', 'openWithEditor', 'waitSessionReady', 'poll', 'assert',
    'LOCALE_MESSAGES', 'resolveLocale', 'VIEW_TYPE', code)
  const simulate = async (writes: number, extraOnOpen = 0) => {
    let text = '正文'
    let open = false
    let reads = 0
    const initial = { version: 8, appliedEdits: 4 }
    const executeCommand = async (id: string, _uri: string, message?: { kind: string; text?: string }) => {
      if (message?.kind === 'sync.test.edit') text = message.text + text
      if (message?.kind === 'settings.open') open = true
      if (message?.kind === 'history.request') text = '正文'
      if (id === 'close') open = false
      if (id === 'info') return { open, ready: open, title: 'Vsidian' }
      // 文档版本已推进，但第一次读取会话时 applyEdit 还没返回。
      if (id === 'session') return { version: 9, appliedEdits: 4 + (reads++ ? writes : 0) + (open ? extraOnOpen : 0) }
    }
    const poll = async (label: string, read: () => unknown) => {
      for (let n = 0; n < 3; n++) {
        const value = await read()
        if (value !== undefined) return value
      }
      throw new Error(label)
    }
    const doc = { getText: () => text, save: async () => true }
    await run({ commands: { executeCommand }, workspace: { openTextDocument: async () => doc }, env: { language: 'en' } },
      { sessionState: 'session', settingsPageInfo: 'info', closeSettingsPage: 'close' },
      () => 'file:///lf.md', async () => {}, async () => initial, poll,
      (ok: boolean, reason: string) => { if (!ok) throw new Error(reason) },
      { en: { 'settings.pageTitle': 'Vsidian' } }, () => 'en', 'editor')
  }
  await simulate(1)
  await expect(simulate(0)).rejects.toThrow(/回执/)
  await expect(simulate(2)).rejects.toThrow(/实际 2/)
  await expect(simulate(1, 1)).rejects.toThrow(/打开设置页不得产生写回/)
})

it('#105 高亮包裹和取消分别等写回回执，不能把早到的正文当作计数已更新', async () => {
  const helper = source.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === 'waitForWriteReceipt')!
  const start = source.text.indexOf("assert(await vscode.commands.executeCommand('onegayi.vsidian.format.highlight')")
  const end = source.text.indexOf('if (doc.isDirty)', start)
  expect(start).toBeGreaterThan(0)
  expect(end).toBeGreaterThan(start)
  const code = ts.transpile(`${helper.getText(source)}; return (async () => { ${source.text.slice(start, end)} })();`,
    { target: ts.ScriptTarget.ES2022 })
  const run = new Function('vscode', 'CMD', 'uri', 'doc', 'poll', 'before', 'assert', 'HIGHLIGHT_DOC_TEXT', 'waitViewState', code)
  const simulate = async (wrap: number, unwrap: number) => {
    let commands = 0
    let reads = 0
    const executeCommand = async (id: string) => {
      if (id === 'session') {
        // 正文已改变，首读仍为前一笔的计数。
        const delta = commands === 1 ? wrap : unwrap
        return { appliedEdits: 7 + (commands === 2 ? wrap : 0) + (reads++ ? delta : 0) }
      }
      if (id === 'onegayi.vsidian.format.highlight') {
        commands++
        reads = 0
      }
      return true
    }
    const doc = { getText: () => commands === 1 ? '==普通段落==。' : '普通段落。' }
    const poll = async (label: string, sample: () => Promise<unknown>) => {
      for (let i = 0; i < 3; i++) {
        const value = await sample()
        if (value !== undefined) return value
      }
      throw new Error(label)
    }
    await run({ commands: { executeCommand } }, { sessionState: 'session', postToPanel: 'post' }, 'file:///highlight.md',
      doc, poll, { appliedEdits: 7 }, (ok: boolean, message: string) => { if (!ok) throw new Error(message) },
      '普通段落。', async () => {})
    expect(commands).toBe(2)
  }
  await simulate(1, 1)
  await expect(simulate(0, 2)).rejects.toThrow()
  await expect(simulate(2, 0)).rejects.toThrow()
  await expect(simulate(1, 0)).rejects.toThrow()
  await expect(simulate(1, 2)).rejects.toThrow()
})

it('替换时 webview 先回显不能替代宿主的一笔写回', async () => {
  const helper = source.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === 'waitForWriteReceipt')!
  const start = source.text.indexOf("await poll('替换下一个写回'")
  const end = source.text.indexOf("assert(doc.isDirty, '替换后文档应 dirty')", start)
  expect(start).toBeGreaterThan(0)
  expect(end).toBeGreaterThan(start)
  const code = ts.transpile(`${helper.getText(source)}; return (async () => { ${source.text.slice(start, end)} })();`,
    { target: ts.ScriptTarget.ES2022 })
  const run = new Function('vscode', 'CMD', 'uri', 'doc', 'poll', 'session0', 'assert', 'text', code)
  async function simulate(delta: number) {
    let reads = 0
    await run({ commands: { executeCommand: async (id: string) => id === 'view'
      ? { text: '替换词' } : { appliedEdits: reads++ === 0 ? 0 : delta } } }, { viewState: 'view', sessionState: 'session' },
    'file:///find.md', { getText: () => '替换词' }, async (label: string, sample: () => Promise<unknown>) => {
      for (let i = 0; i < 2; i++) {
        const state = await sample()
        if (state !== undefined) return state
      }
      throw new Error(label)
    }, { appliedEdits: 0 }, (ok: boolean, reason: string) => { if (!ok) throw new Error(reason) }, '目标词')
  }
  await simulate(1)
  await expect(simulate(2)).rejects.toThrow(/实际 0 → 2/)
  await expect(simulate(0)).rejects.toThrow()
})

it('缓存清理写入真实工作区根的分区，不能选排序更靠前的已移除分区', async () => {
  const start = source.text.indexOf('const storageRoot = initial.storageRoot!')
  const end = source.text.indexOf('await mkdir(junkDir', start)
  expect(start).toBeGreaterThan(0)
  expect(end).toBeGreaterThan(start)
  const code = ts.transpile(`return (async () => { ${source.text.slice(start, end)}; return junkDir })();`,
    { target: ts.ScriptTarget.ES2022 })
  const run = new Function('initial', 'readdir', 'assert', 'wsDir', 'normFsPath', 'vscode', 'rootKeyOf', code)
  const folder = { uri: { fsPath: '/w', toString: () => 'file:///w' } }
  const simulate = (partitions: string[]) => run({ storageRoot: '/store' }, async () => partitions,
    (ok: boolean, msg: string) => { if (!ok) throw new Error(msg) }, '/w', (s: string) => s,
    { workspace: { workspaceFolders: [folder] } }, (uri: string) => uri === 'file:///w' ? 'file-zzz' : 'file-aaa')
  expect(await simulate(['file-aaa', 'file-zzz'])).toBe('/store/vsidian-index/file-zzz/gen-000001-dead')
  await expect(simulate(['file-aaa'])).rejects.toThrow()
})

it('容器嵌入的正文回执先于 dirty 时不得提前放行，也不能只等 dirty', async () => {
  const start = source.text.indexOf("await poll('B 权威文本收到容器位编辑'")
  const end = source.text.indexOf("await waitViewState('p207-容器混排.md'", start)
  expect(start).toBeGreaterThan(0)
  expect(end).toBeGreaterThan(start)
  const code = ts.transpile(`return (async () => { ${source.text.slice(start, end)} })();`, { target: ts.ScriptTarget.ES2022 })
  const run = new Function('poll', 'bDoc', 'assert', code)
  let text = ''
  const doc = { isDirty: true, getText: () => text }
  await run(async (_: string, sample: () => unknown) => {
    expect(await sample()).toBeUndefined()
    text = '【容器混排编辑】'
    doc.isDirty = false
    expect(await sample()).toBeUndefined()
    doc.isDirty = true
    expect(await sample()).toBe(true)
  }, doc, (ok: boolean) => expect(ok).toBe(true))
})

it('重建用例在写新文件之前排除前例迟到的删除，仍要求真实增量恰好加一条边', async () => {
  const start = source.text.indexOf('type IndexState =', source.text.indexOf('索引维护：完整重建读盘'))
  const end = source.text.indexOf('// 磁盘改写（去引用）', start)
  expect(start).toBeGreaterThan(0)
  expect(end).toBeGreaterThan(start)
  const code = ts.transpile(`return (async () => { ${source.text.slice(start, end)} })();`, { target: ts.ScriptTarget.ES2022 })
  const run = new Function('vscode', 'CMD', 'wsDir', 'normFsPath', 'wsUri', 'poll', code)
  async function simulate(delta: number) {
    const actions: string[] = []
    let edges = 204 // #556 已删掉临时文件，但三条出链尚未从索引移除。
    const result = run({
      commands: { executeCommand: async (cmd: string, msg?: { kind: string }) => {
        if (cmd === 'settings') {
          actions.push(msg!.kind)
          edges = 201
          return
        }
        return { available: true, rebuilding: false, roots: [{ fsPath: '/w', hasData: true,
          scanning: false, verifying: false, queued: 0, fileCount: 321, edgeCount: edges, catalogScanning: false, catalogComplete: true }] }
      } },
      workspace: { fs: { writeFile: async (name: string) => { actions.push(name); edges = 201 + delta } } },
    }, { injectSettingsPageMessage: 'settings' }, '/w', (s: string) => s, (s: string) => s,
    async (label: string, sample: () => Promise<unknown>) => {
      const value = await sample()
      if (value === undefined) throw new Error(label)
      return value
    })
    await result
    return actions
  }
  expect(await simulate(1)).toEqual(['index.rebuild', 'rebuild-doc.md'])
  for (const delta of [0, 2]) await expect(simulate(delta)).rejects.toThrow('增量入索引')
})

it('索引计数相同但目录清单仍在扫描时，不启动下一次排除模式变更', () => {
  const start = source.text.indexOf('const completedRootCount =')
  const end = source.text.indexOf('const rootCount =', start)
  expect(start).toBeGreaterThan(0)
  expect(end).toBeGreaterThan(start)
  const code = ts.transpile(`${source.text.slice(start, end)}; return completedRootCount`, { target: ts.ScriptTarget.ES2022 })
  const count = new Function('wsDir', 'normFsPath', code)('/fixture', (s: string) => s)
  const root = { fsPath: '/fixture', fileCount: 24, hasData: true, scanning: false, verifying: false,
    queued: 0, catalogScanning: false, catalogComplete: true }
  expect(count({ roots: [root] })).toBe(24)
  for (const busy of [{ catalogScanning: true }, { catalogComplete: false }, { scanning: true },
    { verifying: true }, { queued: 1 }, { hasData: false }]) {
    expect(count({ roots: [{ ...root, ...busy }] })).toBe(-1)
  }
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
