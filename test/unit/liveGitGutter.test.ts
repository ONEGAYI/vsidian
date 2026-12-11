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
import { fmFoldToggle } from '../../src/webview/frontmatterDecorations'
import {
  aggregateGitGutter, formatGitGutterTooltip, gitGutterLines, refreshGitGutterLocale, setGitGutterLines,
} from '../../src/webview/liveGitGutter'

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

function mount(main: boolean, text = 'alpha\nbeta') {
  let live = true
  const parent = document.body.appendChild(document.createElement('div'))
  const instance = new LiveEditorInstance(parent, {
    send() {}, persistState() {}, isLiveActive: () => live, enableGitGutter: main, initialDark: false,
    images: new ImageResourceManager({ isDirectSrc: () => false, requestHost() {} }),
  })
  mounted.push(instance)
  instance.setSession('main', 'file:///main.md')
  instance.handleFullSync(1, text)
  return { instance, setMode(next: boolean) { live = next; instance.syncGitGutterMode() } }
}
const shown = (i: LiveEditorInstance) => i.view!.state.field(gitGutterLines, false)
const markerRanges = (i: LiveEditorInstance) =>
  Array.from(i.view!.dom.querySelectorAll<HTMLElement>('.vsidian-git-gutter-marker'),
    ({ dataset }) => [Number(dataset.line), Number(dataset.endLine)])

it('双层竖条只在底条挂提示，换语言更新既有锚点但不为顶条补挂', () => {
  installLocale('en', en)
  const { instance } = mount(true, 'first\nsecond\nthird\nfourth\nfifth\nsixth\nseventh')
  const view = instance.view!
  instance.applySettings({ 'editor.gitGutter': true })
  instance.handleGitGutterUpdate(update())

  const marker = (line: number) => view.dom.querySelector(`.vsidian-git-gutter-marker[data-line="${line}"]`)!
  const [underlay, overlay] = marker(5).querySelectorAll<HTMLElement>(':scope > .vsidian-git-gutter-bar')
  const cap = marker(5).querySelector('.vsidian-git-gutter-deletion-slot')!
  const staged = marker(3).querySelector('.vsidian-git-gutter-bar')!
  const unstaged = marker(7).querySelector('.vsidian-git-gutter-bar')!
  expect(underlay!.matches('[data-underlay][data-layer="staged"]')).toBe(true)
  expect(underlay!.nextElementSibling).toBe(overlay)
  expect(overlay!.dataset.layer).toBe('unstaged')
  const checkTooltips = (combined: string, singleStaged: string, singleUnstaged: string) => {
    expect(underlay!.getAttribute('data-tooltip')).toBe(combined)
    expect(overlay!.hasAttribute('data-tooltip')).toBe(false)
    expect(cap.getAttribute('data-tooltip')).toBe(combined)
    expect(staged.getAttribute('data-tooltip')).toBe(singleStaged)
    expect(unstaged.getAttribute('data-tooltip')).toBe(singleUnstaged)
  }
  checkTooltips('Unstaged: Modified, Deleted 2 lines · Staged: Modified, Deleted 3 lines',
    'Staged: Added', 'Unstaged: Added, Deleted 1 line')

  installLocale('zh-cn', zhCn)
  refreshGitGutterLocale(view)
  checkTooltips('未暂存：修改、删除 2 行；已暂存：修改、删除 3 行', '已暂存：新增', '未暂存：新增、删除 1 行')
})

it('隐藏分隔行的修改和删除归入表头，光标显形时回到分隔行', () => {
  const { instance } = mount(true, 'Intro\n\n| Header | Value |\n| --- | --- |\n| Kept | Row |\n\nTail')
  const view = instance.view!
  instance.applySettings({ 'editor.gitGutter': true })
  instance.handleGitGutterUpdate(update({ lines: [
    { line: 4, bar: { kind: 'modified', layer: 'unstaged' }, deletedBottom: { layer: 'staged', deletedCount: 1 } },
    { line: 5, bar: { kind: 'added', layer: 'staged' } },
  ] }))

  expect(markerRanges(instance)).toEqual([[3, 4], [5, 5]])
  view.dispatch({ selection: { anchor: view.state.doc.line(4).from + 2 } })
  expect(markerRanges(instance)).toEqual([[4, 4], [5, 5]])
  view.dispatch({ selection: { anchor: view.state.doc.line(7).from } })
  expect(markerRanges(instance)).toEqual([[3, 4], [5, 5]])
})

it('收起头区聚合 YAML 行，紧邻正文只承接独立变更；展开恢复原行', () => {
  const { instance } = mount(true, '---\ntitle: changed\ntags: [test]\n---\nFirst paragraph')
  const view = instance.view!
  instance.applySettings({ 'editor.gitGutter': true })
  const yamlMark = { line: 2, bar: { kind: 'modified', layer: 'unstaged' } } as const
  instance.handleGitGutterUpdate(update({ lines: [yamlMark] }))

  expect(markerRanges(instance)).toEqual([[2, 2]])
  view.dispatch({ effects: fmFoldToggle.of(null) })
  expect(markerRanges(instance)).toEqual([[1, 4]])

  instance.handleGitGutterUpdate(update({ generation: 2, lines: [
    yamlMark, { line: 5, bar: { kind: 'modified', layer: 'staged' } },
  ] }))
  expect(markerRanges(instance)).toEqual([[1, 4], [5, 5]])
  expect(view.dom.querySelector('.vsidian-git-gutter-marker[data-line="5"] [data-layer="unstaged"]')).toBeNull()
  view.dispatch({ effects: fmFoldToggle.of(null) })
  expect(markerRanges(instance)).toEqual([[2, 2], [5, 5]])
})

it('折叠到文末的头区仍由标题承接闭合围栏的删除锚点', () => {
  const { instance } = mount(true, '---\ntitle: only\n---')
  instance.applySettings({ 'editor.gitGutter': true })
  instance.handleGitGutterUpdate(update({ lines: [{ line: 3, deletedBottom: { layer: 'unstaged', deletedCount: 1 } }] }))
  instance.view!.dispatch({ effects: fmFoldToggle.of(null) })
  expect(markerRanges(instance)).toEqual([[1, 3]])
})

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
