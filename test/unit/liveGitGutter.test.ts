// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { EditorState } from '@codemirror/state'
import { installLocale } from '../../src/shared/i18n'
import { en } from '../../src/shared/locales/en'
import { zhCn } from '../../src/shared/locales/zh-cn'
import { isHostToWebview, type GitGutterUpdateMessage } from '../../src/shared/protocol'
import type { GitGutterResult } from '../../src/shared/gitGutterDiff'
import { LiveEditorInstance } from '../../src/webview/liveInstance'
import { ImageResourceManager } from '../../src/webview/imageResource'
import { aggregateGitGutter, formatGitGutterTooltip, gitGutterLines, setGitGutterLines } from '../../src/webview/liveGitGutter'

const mixed: GitGutterResult = [
  { line: 1, deletedTop: { layer: 'staged', deletedCount: 2 } },
  { line: 3, bar: { layer: 'staged', kind: 'added' } },
  { line: 5, bar: { layer: 'unstaged', kind: 'modified' }, stagedBar: { layer: 'staged', kind: 'modified' },
    deletedBottom: { layer: 'unstaged', deletedCount: 2 }, stagedDeletedBottom: { layer: 'staged', deletedCount: 3 } },
  { line: 7, bar: { layer: 'unstaged', kind: 'added' }, deletedBottom: { layer: 'unstaged', deletedCount: 1 } },
  { line: 10, bar: { layer: 'staged', kind: 'added' } },
]

function update(options: Partial<GitGutterUpdateMessage> = {}): GitGutterUpdateMessage {
  return { kind: 'gitGutter.update', sessionId: 'main', generation: 1, documentVersion: 1, lines: mixed, ...options }
}

describe('Git 装订线协议与可见源区间', () => {
  it('验证稀疏升序坐标、会话和代次，拒绝错误的双层与删除计数', () => {
    expect(isHostToWebview(update())).toBe(true)
    expect(isHostToWebview(update({ lines: [] }))).toBe(true)
    for (const bad of [
      update({ sessionId: '' }), update({ generation: -1 }), update({ documentVersion: 1.5 }),
      update({ lines: [mixed[1]!, mixed[0]!] }), update({ lines: [mixed[0]!, mixed[0]!] }),
      update({ lines: [{ line: 1, deletedBottom: { layer: 'staged', deletedCount: 0 } }] }),
      update({ lines: [{ line: 1, stagedBar: { layer: 'staged', kind: 'modified' } }] }),
    ]) expect(isHostToWebview(bad)).toBe(false)
  })

  it('区间含两端，分层保留新增、修改与删除总量，范围外不串入', () => {
    const block = aggregateGitGutter(mixed, 3, 7)!
    expect(block).toEqual({
      startLine: 3, endLine: 7,
      unstaged: { bars: ['modified', 'added'], deletedTop: 0, deletedBottom: 3 },
      staged: { bars: ['added', 'modified'], deletedTop: 0, deletedBottom: 3 },
    })
    expect(aggregateGitGutter(mixed, 8, 9)).toBeNull()
    expect(aggregateGitGutter(mixed, 1, 1)?.staged.deletedTop).toBe(2)
    installLocale('en', en)
    expect(formatGitGutterTooltip(block)).toBe('Unstaged: Modified, Added, Deleted 3 lines · Staged: Added, Modified, Deleted 3 lines')
    installLocale('zh-cn', zhCn)
    expect(formatGitGutterTooltip(block)).toBe('未暂存：修改、新增、删除 3 行；已暂存：新增、修改、删除 3 行')
  })

  it('保留行内键入期间的提示，遇到换行变动清空旧坐标', () => {
    let state = EditorState.create({ doc: 'a\nb', extensions: gitGutterLines })
    const lines = [{ line: 2, bar: { kind: 'modified', layer: 'unstaged' } }] as const
    state = state.update({ effects: setGitGutterLines.of(lines) }).state
    state = state.update({ changes: { from: 0, insert: '!' } }).state
    expect(state.field(gitGutterLines)).toBe(lines)
    state = state.update({ changes: { from: 1, insert: '\n' } }).state
    expect(state.field(gitGutterLines)).toEqual([])
  })
})

const mounted: LiveEditorInstance[] = []
afterEach(() => {
  for (const instance of mounted.splice(0)) instance.destroy()
  document.body.replaceChildren()
})

function mount(main: boolean) {
  let live = true
  const parent = document.body.appendChild(document.createElement('div'))
  const instance = new LiveEditorInstance(parent, {
    send() {}, persistState() {}, isLiveActive: () => live, enableGitGutter: main, initialDark: false,
    images: new ImageResourceManager({ isDirectSrc: () => false, requestHost() {} }),
  })
  mounted.push(instance)
  instance.setSession('main', 'file:///main.md')
  instance.handleFullSync(1, 'alpha\nbeta')
  return { instance, setMode(next: boolean) { live = next; instance.syncGitGutterMode() } }
}
const shown = (i: LiveEditorInstance) => i.view!.state.field(gitGutterLines, false)

it('仅主 Live 热装配；先到的快照在设置/正文版本就绪后应用，迟到与跨会话更新无效', () => {
  const { instance: main, setMode } = mount(true)
  const { instance: embedded } = mount(false)
  expect(shown(main)).toBeUndefined()
  main.handleGitGutterUpdate(update())
  main.applySettings({ 'editor.gitGutter': true })
  embedded.applySettings({ 'editor.gitGutter': true })
  embedded.handleGitGutterUpdate(update())
  expect(shown(main)).toBe(mixed)
  expect(shown(embedded)).toBeUndefined()
  main.handleGitGutterUpdate(update({ sessionId: 'other', generation: 20, lines: [] }))
  main.handleGitGutterUpdate(update({ lines: [] }))
  expect(shown(main)).toBe(mixed)
  main.handleGitGutterUpdate(update({ generation: 2, documentVersion: 2, lines: [] }))
  expect(shown(main)).toBe(mixed)
  main.handleDocChanged({ kind: 'doc.changed', origin: 'external', version: 2, changes: [{ offset: 0, length: 0, text: '!' }] })
  expect(shown(main)).toEqual([])
  main.handleGitGutterUpdate(update({ generation: 3 })) // 旧正文版本
  expect(shown(main)).toEqual([])
  setMode(false)
  main.handleGitGutterUpdate(update({ generation: 4, documentVersion: 2 }))
  expect(shown(main)).toBeUndefined()
  setMode(true)
  expect(shown(main)).toEqual([])
  main.handleGitGutterUpdate(update({ generation: 5, documentVersion: 2 }))
  expect(shown(main)).toBe(mixed)
  main.applySettings({ 'editor.gitGutter': false })
  expect(shown(main)).toBeUndefined()
})
