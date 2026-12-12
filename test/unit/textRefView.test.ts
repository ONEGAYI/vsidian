// @vitest-environment jsdom
import { afterEach, expect, it } from 'vitest'
import { TextRefView } from '../../src/webview/textRefView'

const lines = Array.from({ length: 150 }, (_, i) => 'token' + i + '😀')
const payload = { text: lines.join('\n'), font: {}, lineNumbers: true, languageId: 'ts',
  hasWindow: true, beginLine: 501, endLine: 650, locateLine: 501 }
const scroll = document.createElement('div')
const view = () => {
  document.body.append(scroll)
  const v = new TextRefView(scroll, scroll)
  v.setDocument(payload)
  return v
}
afterEach(() => {
  scroll.remove()
  scroll.scrollTop = 0
})

function copy() {
  const event = new Event('copy', { bubbles: true, cancelable: true })
  const data = new Map<string, string>()
  Object.defineProperty(event, 'clipboardData', { value: { setData: data.set.bind(data) } })
  scroll.dispatchEvent(event)
  return data
}

it('同窗不写 DOM，分层着色保留行及选区，滑动只换出窗行', () => {
  const v = view()
  try {
    const rows = () => scroll.querySelectorAll('.vsidian-text-line')
    const gutter = () => scroll.querySelectorAll('.vsidian-text-gutter-line')
    const first = rows()[0], kept = rows()[12], number = gutter()[12]
    const text = kept.firstChild!.firstChild!
    document.getSelection()!.setBaseAndExtent(text, 1, text, 5)
    scroll.scrollTop = 2
    v.updateNow()
    expect(rows()[12]).toBe(kept)
    expect(document.getSelection()!.anchorNode).toBe(text)
    v.applyTokens('textmate', ['red'], [12, 2, 3, 0, 0])
    expect(kept.querySelector('span')!.style.color).toBe('red')
    expect(document.getSelection()!.toString()).toBe('oken')
    scroll.scrollTop = 21 * 13
    v.updateNow()
    expect(rows()[7]).toBe(kept)
    expect(gutter()[7]).toBe(number)
    expect(first.isConnected).toBe(false)
    expect(document.getSelection()!.toString()).toBe('oken')
    expect(copy().size).toBe(0)
  } finally { v.dispose() }
})

it('同一行跨 token 的短选在着色刷新和反向回收后保持精确，主动清选后不接管', () => {
  const v = view()
  try {
    scroll.scrollTop = 140 * 21
    v.updateNow()
    const row = [...scroll.querySelectorAll('.vsidian-text-line')].at(-1)!
    const text = row.firstChild!.firstChild!
    document.getSelection()!.setBaseAndExtent(text, 1, text, 10)
    v.applyTokens('semantic', ['blue'], [149, 3, 2, 0, 0])
    expect(document.getSelection()!.toString()).toBe('oken149😀')
    scroll.scrollTop = 0
    v.updateNow()
    expect([...copy()]).toEqual([['text/plain', 'oken149😀']])
    scroll.scrollTop = 140 * 21
    v.updateNow()
    document.getSelection()!.removeAllRanges()
    document.dispatchEvent(new Event('selectionchange'))
    expect(copy().size).toBe(0)
  } finally { v.dispose() }
})

it('反向选区回收后按 #range 内的绝对行和 UTF-16 列切 LF，重装与销毁清理', () => {
  const v = view()
  const select = () => {
    const rows = scroll.querySelectorAll('.vsidian-text-line')
    document.getSelection()!.setBaseAndExtent(rows[9].firstChild!.firstChild!, 4, rows[0].firstChild!.firstChild!, 2)
    scroll.scrollTop = 21 * 70
    v.updateNow()
    expect([...copy()]).toEqual([['text/plain', lines.slice(0, 10).join('\n').slice(2, -4)]])
    scroll.scrollTop = 0
    v.updateNow()
    expect(document.getSelection()!.anchorOffset).toBe(4)
    expect(document.getSelection()!.focusOffset).toBe(2)
  }
  try {
    select()
    v.setDocument(payload)
    expect(copy().size).toBe(0)
    select()
  } finally { v.dispose() }
  expect(copy().size).toBe(0)
})
