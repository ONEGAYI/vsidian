// @vitest-environment jsdom
// 阅读视图按需挂载的 DOM 层契约（工单 #7）：
// - 布局可用时虚拟化：只挂载窗口内块，屏外块以上下 spacer 占位（布局信息
//   占位，非内容节点）；挂载是真实按需创建（不是整篇渲染后隐藏）
// - 滚动不重复解析：setDocument 一次全文切块，任意次滚动 parseCount 不增
// - 回收：离开窗口的块节点移除；保留块不重建（元素身份稳定）
// - 挂载后回填实测高度（占位估计 → 实测），回收块保留最后实测值
// - 源 offset 映射与滚动定位基于块模型（目标块可在屏外，不依赖其已挂载）
// - 无布局（jsdom 隐藏容器 clientHeight=0）回退全量渲染路径
//
// 布局桩：jsdom 无排版——offsetHeight 经原型 getter 桩为定值（两种档位：
// 与估计一致 36px / 大于估计 40px），clientHeight 经实例属性桩为 400。
// 视觉布局的真实行为（spacer 稳定性、图片尺寸变化）在集成宿主验证。
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { VirtualReadingView } from '../../src/webview/readingVirtualView'
import { createReadingContainer, createReadingSnapshotElement, populateReadingBlockContent, READING_CLASS_NAMES } from '../../src/webview/readingView'
import { splitReadingBlocks, splitReadingFragment } from '../../src/webview/readingBlocks'
import { blockTops, computeMountWindow } from '../../src/webview/readingViewport'
import { Text } from '@codemirror/state'
import { foldableSpansCached } from '../../src/webview/headingFold'
import { markdownTreeParser } from '../../src/shared/markdownDoc'

it('源文 HTML 的属性不能触发或劫持本笔记的脚注跳转，嵌套阅读实例各自定位', () => {
  const root = createReadingContainer()
  const inner = createReadingContainer()
  const view = new VirtualReadingView(root)
  const nested = new VirtualReadingView(inner)
  const scroll = vi.fn()
  const original = HTMLElement.prototype.scrollIntoView
  HTMLElement.prototype.scrollIntoView = scroll
  document.body.append(root)
  try {
    view.setDocument('<div data-fn-item="1" data-vsidian-footnote-item="1" tabindex="-1"><button data-fn-ref="0" data-fn-number="1" data-vsidian-footnote-ref="0" data-vsidian-footnote-number="1">假引用</button></div>\n\n外^[外注]')
    root.querySelector<HTMLButtonElement>('div[data-fn-item] button')!.click()
    expect(scroll).not.toHaveBeenCalled()
    const outerRef = root.querySelector<HTMLButtonElement>('.vsidian-footnote-ref')!
    const outerNote = root.querySelector('li')!
    nested.setDocument('内^[内注]')
    root.prepend(inner)
    outerRef.click()
    expect(document.activeElement).toBe(outerNote)
    inner.querySelector<HTMLButtonElement>('.vsidian-footnote-ref')!.click()
    expect(document.activeElement).toBe(inner.querySelector('li'))
  } finally {
    HTMLElement.prototype.scrollIntoView = original
    nested.dispose()
    view.dispose()
    root.remove()
  }
})

it('缓存块的重复脚注在隐藏回退、原生嵌套、快照和片段挂载中均恢复原文', () => {
  const text = '<details open><summary>展开</summary>\n\n内部[^x]\n\n</details>\n\n外部[^x]\n\n[^x]: **共享** & "文本"'
  const blocks = splitReadingBlocks(text)
  const container = createReadingContainer()
  const view = new VirtualReadingView(container)
  const tooltip = (root: HTMLElement) => root.querySelector('details .vsidian-footnote-ref')?.getAttribute('data-tooltip')
  const expected = '**共享** & "文本"'
  try {
    view.setDocument(text, { blocks, parsedNow: false })
    expect(view.getStats().virtualized).toBe(false)
    expect(tooltip(container)).toBe(expected)
    expect(tooltip(createReadingSnapshotElement(blocks[0]!, text))).toBe(expected)
    const fragment = document.createElement('div')
    populateReadingBlockContent(fragment, splitReadingFragment(text, text)[0]!, text)
    expect(tooltip(fragment)).toBe(expected)
  } finally {
    view.dispose()
  }
})

it('原生折叠区内的标题保留阅读定位锚点', () => {
  const container = createReadingContainer()
  const view = new VirtualReadingView(container)
  const text = '前文\n\n<details><summary>展开</summary>\n\n### 内部标题\n\n正文\n\n</details>'
  try {
    view.setDocument(text)
    const target = text.indexOf('### 内部标题')
    expect(view.anchorStartFor(target + 4)).toBe(target)
    view.scrollToOffset(target + 4)
    expect(container.querySelector('details')?.open).toBe(true)
  } finally {
    view.dispose()
  }
})

it('折叠原生容器内的标题只隐藏其正文，不移走 summary 或同级标题', () => {
  const container = createReadingContainer()
  const view = new VirtualReadingView(container)
  const text = '<details open><summary>打开</summary>\n\n### 内部标题\n\n应隐藏\n\n### 下一节\n\n应显示\n\n</details>'
  try {
    view.setDocument(text)
    const spans = foldableSpansCached(Text.of(text.split('\n')), markdownTreeParser.parse(text))
    const target = spans.find(span => span.key === text.indexOf('### 内部标题'))!
    expect(target).toBeDefined()
    view.setFoldState(spans, new Set([target.key]))
    expect([...container.querySelectorAll('details summary, details h3')].map(el => el.textContent)).toEqual(['打开', '内部标题', '下一节'])
    expect(container.querySelector('details')?.textContent).not.toContain('应隐藏')
    expect(container.querySelector('details')?.textContent).toContain('应显示')
  } finally {
    view.dispose()
  }
})

it('外壳起点落在被折叠首节内时保留同一 details 内的下一同级节与 open 状态', () => {
  const container = createReadingContainer()
  const view = new VirtualReadingView(container)
  const text = [
    '## First section',
    '',
    '<details open><summary>Shared shell</summary>',
    '',
    'First body',
    '',
    '## Next section',
    '',
    'Next body',
    '',
    '</details>',
    '',
    'Outside body',
  ].join('\n')
  try {
    view.setDocument(text)
    const spans = foldableSpansCached(Text.of(text.split('\n')), markdownTreeParser.parse(text))
    const first = spans.find(span => span.key === text.indexOf('## First section'))!
    expect(first).toBeDefined()
    view.setFoldState(spans, new Set([first.key]))
    const details = container.querySelector('details')
    expect(details).not.toBeNull()
    expect(details?.open).toBe(true)
    expect(details?.textContent).not.toContain('First body')
    expect(details?.textContent).not.toContain('Shared shell')
    expect(details?.querySelector('h2')?.textContent).toBe('Next section')
    expect(details?.textContent).toContain('Next body')
    expect(container.textContent).toContain('Outside body')
    // 展开首节后 summary 与首节正文恢复
    view.setFoldState(spans, new Set())
    const restored = container.querySelector('details')
    expect(restored?.open).toBe(true)
    expect(restored?.querySelector('summary')?.textContent).toBe('Shared shell')
    expect(restored?.textContent).toContain('First body')
    expect(restored?.textContent).toContain('Next body')

    // 无源码 open 属性但被用户手动展开的 details，折起首节后仍保留 open 状态
    const closedSource = text.replace('<details open>', '<details>')
    view.setDocument(closedSource)
    const closedSpans = foldableSpansCached(Text.of(closedSource.split('\n')), markdownTreeParser.parse(closedSource))
    const closedFirst = closedSpans.find(span => span.key === closedSource.indexOf('## First section'))!
    const manualDetails = container.querySelector('details')!
    manualDetails.open = true
    manualDetails.dispatchEvent(new Event('toggle'))
    view.setFoldState(closedSpans, new Set([closedFirst.key]))
    const keptManual = container.querySelector('details')
    expect(keptManual?.open).toBe(true)
    expect(keptManual?.querySelector('h2')?.textContent).toBe('Next section')
    expect(keptManual?.textContent).not.toContain('First body')
  } finally {
    view.dispose()
  }
})

it('整个配对 details 落在被折叠节内且无可见后继时整块移除，展开后恢复', () => {
  const container = createReadingContainer()
  const view = new VirtualReadingView(container)
  const text = [
    '## First section',
    '',
    '<details open><summary>Only first</summary>',
    '',
    'First body',
    '',
    '</details>',
    '',
    '## Next section',
    '',
    'Next body',
  ].join('\n')
  try {
    view.setDocument(text)
    const spans = foldableSpansCached(Text.of(text.split('\n')), markdownTreeParser.parse(text))
    const first = spans.find(span => span.key === text.indexOf('## First section'))!
    expect(first).toBeDefined()
    view.setFoldState(spans, new Set([first.key]))
    expect(container.querySelectorAll('details')).toHaveLength(0)
    expect(container.textContent).not.toContain('First body')
    expect(container.textContent).toContain('Next section')
    expect(container.textContent).toContain('Next body')
    view.setFoldState(spans, new Set())
    expect(container.querySelectorAll('details')).toHaveLength(1)
    expect(container.textContent).toContain('First body')
  } finally {
    view.dispose()
  }
})

describe('阅读查找：源区间映射到可见文字', () => {
  it('隐藏的表格分隔符以只读源码行显形，当前命中精确标记，清除与销毁释放浮层', () => {
    const root = document.createElement('div')
    root.id = 'app'
    const container = createReadingContainer()
    root.append(container)
    document.body.append(root)
    const view = new VirtualReadingView(container)
    try {
      view.setDocument('| name | state |\n| --- | --- |\n| build | ok |\n\nbelow')
      view.highlightMatches([{ from: 0, to: 1 }, { from: 7, to: 8 }], 0)
      const popup = root.querySelector('.vsidian-reading-find-source')
      expect(popup).not.toBeNull()
      expect(popup?.querySelector('code')?.textContent).toBe('| name | state |')
      expect(popup?.querySelector('.vsidian-find-match-current')?.textContent).toBe('|')
      expect(container.contains(popup)).toBe(false)
      expect(popup?.querySelector('input, textarea, [contenteditable]')).toBeNull()
      view.highlightMatches([{ from: 0, to: 1 }, { from: 7, to: 8 }], 1)
      expect(root.querySelectorAll('.vsidian-reading-find-source')).toHaveLength(1)
      expect(root.querySelector('.vsidian-find-match-current')?.getAttribute('data-vsidian-find-index')).toBe('1')
      view.highlightMatches([], 0)
      expect(root.querySelector('.vsidian-reading-find-source')).toBeNull()
      view.highlightMatches([{ from: 0, to: 1 }], 0)
      view.dispose()
      expect(root.querySelector('.vsidian-reading-find-source')).toBeNull()
    } finally {
      view.dispose()
      root.remove()
    }
  })

  function setupFind(text: string, word: string, index = 0) {
    const container = createReadingContainer()
    const view = new VirtualReadingView(container)
    view.setDocument(text)
    const matches = Array.from(text.matchAll(new RegExp(word, 'g')), m => ({ from: m.index, to: m.index + m[0].length }))
    view.highlightMatches(matches, index)
    return { container, view, matches }
  }

  it('围栏语言名与正文相同时，隐藏 info 不得挪用可见代码作高亮', () => {
    const { container, view, matches } = setupFind('```js\njs\n```', 'js')
    expect(container.querySelector('.vsidian-find-match-current')).toBeNull()
    view.highlightMatches(matches, 1)
    expect(container.querySelector('.vsidian-find-match-current')?.textContent).toBe('js')
    view.dispose()
  })

  it('长代码块后续分片的字面围栏仍按代码正文高亮', () => {
    const text = '````js\n' + Array(59).fill('plain').join('\n') + '\n```\nhit\n````'
    const { container, view } = setupFind(text, '```', 1)
    // 60 行阈值切两片：后续分片是第二个代码块（行号 data 属性已随 2026-10
    // 卡内行号退场移除，改按分片序定位）
    expect(container.querySelector('.vsidian-reading-code-block pre .vsidian-find-match-current')?.textContent).toBe('```')
    view.dispose()
  })

  it('降级 frontmatter 的可见源码参与精确高亮，成型头区仍不染合成文字', () => {
    const { container, view } = setupFind('---\nnested:\n  child: hit\n---\n\nvisible', 'hit')
    expect(container.querySelector('pre .vsidian-find-match-current')?.textContent).toBe('hit')
    view.dispose()
    const formed = setupFind('---\ntitle: hit\n---\n\nvisible', 'hit')
    expect(formed.container.querySelector('.vsidian-find-match')).toBeNull()
    formed.view.dispose()
  })

  it('未解析的引用式链接仍是可见原文，不得导致后续普通文字映射失败', () => {
    const { container, view } = setupFind('[foo][missing] hit', 'hit')
    expect(container.querySelector('.vsidian-find-match-current')?.textContent).toBe('hit')
    view.dispose()
  })

  it('拒绝的引用定义按可见原文高亮，同名合法定义不能替它显形', () => {
    for (const text of ['[ref]: javascript:alert(hit)', '[ref]: note.md\n\n[ref]: javascript:alert(hit)']) {
      const { container, view } = setupFind(text, 'hit')
      expect(container.querySelector('.vsidian-find-match-current')?.textContent).toBe('hit')
      view.dispose()
    }
  })

  it('同名已解析/未解析引用并存，全文定义与归一化不能靠 DOM 链接文字猜测', () => {
    const { container, view, matches } = setupFind('[foo][ref] [foo][missing] hit\n\n[REF]: note.md', 'foo')
    expect(container.querySelector('a .vsidian-find-match-current')?.textContent).toBe('foo')
    view.highlightMatches(matches, 1)
    expect(container.querySelector('.vsidian-find-match-current')?.textContent).toBe('foo')
    expect(container.querySelector('a .vsidian-find-match-current')).toBeNull()
    view.dispose()
    const collapsed = setupFind('[foo][] [foo] hit\n\n[FOO]: note.md', 'foo')
    expect(collapsed.container.querySelectorAll('a .vsidian-find-match')).toHaveLength(2)
    collapsed.view.dispose()
  })

  it('已解析 shortcut 引用的隐藏括号不得冒充后面的可见括号', () => {
    const { container, view, matches } = setupFind('[foo]] hit\n\n[foo]: hit.md', '\\]')
    expect(container.querySelector('.vsidian-find-match-current')).toBeNull()
    view.highlightMatches(matches, 1)
    expect(container.querySelector('.vsidian-find-match-current')?.textContent).toBe(']')
    view.dispose()
  })

  it('部分隐藏的匹配显示完整源码；普通文字命中不保留浮层', () => {
    const root = document.createElement('div')
    root.id = 'app'
    const container = createReadingContainer()
    root.append(container)
    document.body.append(root)
    const view = new VirtualReadingView(container)
    try {
      view.setDocument('**hit** and tail')
      view.highlightMatches([{ from: 0, to: 7 }], 0)
      expect(container.querySelector('.vsidian-find-match-current')?.textContent).toBe('hit')
      expect(root.querySelector('.vsidian-reading-find-source .vsidian-find-match-current')?.textContent).toBe('**hit**')
      view.highlightMatches([{ from: 2, to: 5 }], 0)
      expect(root.querySelector('.vsidian-reading-find-source')).toBeNull()
    } finally { view.dispose(); root.remove() }
  })

  it('转义后的可见表格竖线直接高亮，不把正文字符当成隐藏分隔符', () => {
    const root = document.createElement('div')
    root.id = 'app'
    const container = createReadingContainer()
    root.append(container)
    document.body.append(root)
    const view = new VirtualReadingView(container)
    try {
      const text = '| A | B |\n| --- | --- |\n| \\| | keep |'
      const from = text.indexOf('\\|') + 1
      view.setDocument(text)
      view.highlightMatches([{ from, to: from + 1 }], 0)
      expect(container.querySelector('td .vsidian-find-match-current')?.textContent).toBe('|')
      expect(root.querySelector('.vsidian-reading-find-source')).toBeNull()
    } finally { view.dispose(); root.remove() }
  })

  it('源码浮层仅写入文本，隐藏注释内的 HTML 不生成元素或可执行属性', () => {
    const root = document.createElement('div')
    root.id = 'app'
    const container = createReadingContainer()
    root.append(container)
    document.body.append(root)
    const view = new VirtualReadingView(container)
    try {
      const text = 'visible <!-- <img src=x onerror=alert(1)> hidden --> tail'
      const from = text.indexOf('hidden')
      view.setDocument(text)
      view.highlightMatches([{ from, to: from + 6 }], 0)
      const popup = root.querySelector('.vsidian-reading-find-source')
      expect(popup?.querySelector('code')?.textContent).toBe(text)
      expect(popup?.querySelector('img, script, [onerror]')).toBeNull()
      expect(popup?.querySelector('.vsidian-find-match-current')?.textContent).toBe('hidden')
    } finally { view.dispose(); root.remove() }
  })

  it('长源码行的反馈有界，emoji 不因截断变成半个代理对', () => {
    const root = document.createElement('div')
    root.id = 'app'
    const container = createReadingContainer()
    root.append(container)
    document.body.append(root)
    const view = new VirtualReadingView(container)
    try {
      const text = `visible <!-- ${'😀'.repeat(501)}hidden${'😀'.repeat(501)} --> tail`
      const from = text.indexOf('hidden')
      view.setDocument(text)
      view.highlightMatches([{ from, to: from + 6 }], 0)
      const code = root.querySelector('.vsidian-reading-find-source code')?.textContent ?? ''
      expect(code.length).toBeLessThanOrEqual(328)
      expect(code).toContain('hidden')
      expect(code).toMatch(/^\.\.\./)
      expect(code).not.toMatch(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/u)
    } finally { view.dispose(); root.remove() }
  })

  it('整篇只有隐藏注释时仍提供源码命中反馈，不依赖可见块存在', () => {
    const root = document.createElement('div')
    root.id = 'app'
    const container = createReadingContainer()
    root.append(container)
    document.body.append(root)
    const view = new VirtualReadingView(container)
    try {
      view.setDocument('<!-- hidden -->')
      view.highlightMatches([{ from: 5, to: 11 }], 0)
      expect(container.querySelector('.vsidian-reading-block')).toBeNull()
      expect(root.querySelector('.vsidian-reading-find-source code')?.textContent).toBe('<!-- hidden -->')
      expect(root.querySelector('.vsidian-reading-find-source .vsidian-find-match-current')?.textContent).toBe('hidden')
    } finally { view.dispose(); root.remove() }
  })

  it('callout 只标记命中文字，全部命中与当前命中区分；导航不嵌套包裹', () => {
    const { container, view, matches } = setupFind('> [!note] Title\n> alpha hit\n> **hit** beta', 'hit')
    expect(Array.from(container.querySelectorAll('.vsidian-find-match'), el => el.textContent)).toEqual(['hit', 'hit'])
    expect(container.querySelector('.vsidian-find-match-current')?.textContent).toBe('hit')
    view.highlightMatches(matches, 1)
    expect(container.querySelector('strong .vsidian-find-match-current')?.textContent).toBe('hit')
    expect(container.querySelector('.vsidian-find-match .vsidian-find-match')).toBeNull()
    view.highlightMatches([], 0)
    expect(container.querySelector('.vsidian-find-match')).toBeNull()
    expect(container.querySelector('strong')?.textContent).toBe('hit')
    view.dispose()
  })

  it('隐藏的链接目标、双链目标、图片 alt 与公式不得误标相同的可见文字', () => {
    const text = '[link](hit.md) hit [[hit|alias]] hit ![hit](hit.png) $hit$ hit'
    const { container, view, matches } = setupFind(text, 'hit', 0)
    expect(Array.from(container.querySelectorAll('.vsidian-find-match'), el => el.textContent)).toEqual(['hit', 'hit', 'hit'])
    expect(container.querySelector('.vsidian-find-match-current')).toBeNull()
    view.highlightMatches(matches, 1)
    expect(container.querySelector('.vsidian-find-match-current')?.textContent).toBe('hit')
    expect(container.querySelector('a .vsidian-find-match')).toBeNull()
    expect(container.querySelector('.katex .vsidian-find-match')).toBeNull()
    view.dispose()
  })

  it('跨行内标记的源码匹配只包裹可见部分，保留链接与强调元素身份', () => {
    const text = 'left **hit** [alias](note.md) right'
    const { container, view } = setupFind(text, 'left \\*\\*hit\\*\\* \\[alias\\]')
    expect(Array.from(container.querySelectorAll('.vsidian-find-match'), el => el.textContent).join('')).toBe('left hit alias')
    expect(container.querySelector('a')?.getAttribute('href')).toBe('note.md')
    view.dispose()
  })

  it('列表、表格与代码内命中精确落在正文，emoji 不拆分代理对', () => {
    const text = '- [x] hit\n\n| key | value |\n| --- | --- |\n| hit | `hit` |\n\n```js\nconst hit = "😀";\n```'
    const { container, view } = setupFind(text, 'hit')
    expect(container.querySelectorAll('.vsidian-find-match')).toHaveLength(4)
    expect(container.querySelector('input[type=checkbox]')).toBeTruthy()
    const from = text.indexOf('😀')
    view.highlightMatches([{ from, to: from + 2 }], 0)
    expect(container.querySelector('.vsidian-find-match-current')?.textContent).toBe('😀')
    view.dispose()
  })

  it('HTML 实体的源码区间指向解码后的字符，隐藏注释里的命中不串位', () => {
    const text = '&amp; <!-- hit --> hit'
    const { container, view } = setupFind(text, 'hit')
    expect(container.querySelectorAll('.vsidian-find-match')).toHaveLength(1)
    expect(container.querySelector('.vsidian-find-match-current')).toBeNull()
    view.highlightMatches([{ from: 0, to: 5 }], 0)
    expect(container.querySelector('.vsidian-find-match-current')?.textContent).toBe('&')
    view.dispose()
  })

  it('虚拟窗口重挂载后恢复文字高亮，导航与清除不重解析全文', () => {
    const text = Array.from({ length: 100 }, (_, i) => `hit ${i}`).join('\n\n')
    const container = createReadingContainer()
    stubClientHeight(container, 400)
    const view = new VirtualReadingView(container, { bufferPx: 100 })
    view.setDocument(text)
    const matches = Array.from(text.matchAll(/hit/g), m => ({ from: m.index, to: m.index + 3 }))
    view.highlightMatches(matches, 50)
    view.scrollToOffset(matches[50]!.from)
    expect(container.querySelector('.vsidian-find-match-current')?.textContent).toBe('hit')
    view.scrollToOffset(0)
    view.scrollToOffset(matches[50]!.from)
    expect(container.querySelectorAll('.vsidian-find-match-current')).toHaveLength(1)
    expect(view.getStats().parseCount).toBe(1)
    view.dispose()
  })
})

/** 生成 n 个单行段落块（空行分隔） */
function makeDoc(n: number): string {
  const lines: string[] = []
  for (let i = 0; i < n; i++) {
    if (i > 0) {
      lines.push('')
    }
    lines.push(`第 ${i} 段普通文本内容`)
  }
  return lines.join('\n') + '\n'
}

/** 把容器 clientHeight 桩为指定值（0 = 无布局回退） */
function stubClientHeight(container: HTMLElement, h: number): void {
  Object.defineProperty(container, 'clientHeight', { value: h, configurable: true })
}

function mountedStarts(container: HTMLElement): string[] {
  return Array.from(container.querySelectorAll<HTMLElement>(`.${READING_CLASS_NAMES.block}`)).map(
    (el) => el.dataset['vsidianSrcStart'] ?? '',
  )
}

describe('VirtualReadingView：按需挂载与占位', () => {
  let heightSpy: ReturnType<typeof vi.spyOn>

  beforeEach(() => {
    heightSpy = vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(36)
  })
  afterEach(() => {
    heightSpy.mockRestore()
  })

  it('布局可用：只挂载窗口内块，上下 spacer 占位屏外高度', () => {
    const text = makeDoc(100)
    const container = createReadingContainer()
    stubClientHeight(container, 400)
    const view = new VirtualReadingView(container, { bufferPx: 600 })
    view.setDocument(text)
    const stats = view.getStats()
    expect(stats.virtualized).toBe(true)
    expect(stats.totalBlocks).toBe(100)
    // 窗口 [0,1000)，单行段落估计 24+12=36px → 块 0..27（28 块）
    expect(stats.mountedBlocks).toBe(28)
    // 容器结构：spacerTop + 窗口块 + spacerBottom（屏外块无内容节点）
    const children = Array.from(container.children)
    expect(children).toHaveLength(28 + 2)
    expect(children[0]!.classList.contains(READING_CLASS_NAMES.spacerTop)).toBe(true)
    expect(children[children.length - 1]!.classList.contains(READING_CLASS_NAMES.spacerBottom)).toBe(true)
    // 顶部 spacer 高度为 0；底部 spacer = 屏外总高估计（72 块 × 36px）
    expect((children[0]! as HTMLElement).style.height).toBe('0px')
    const bottomPx = Number.parseFloat((children[children.length - 1]! as HTMLElement).style.height)
    expect(bottomPx).toBe(72 * 36)
    // 挂载块带源锚点且按块序排列
    const blocks = splitReadingBlocks(text)
    expect(mountedStarts(container)).toEqual(
      blocks.slice(0, 28).map((b) => String(b.start)),
    )
  })

  it('挂载是真实按需创建：屏外块不出现在 DOM（非隐藏整篇）', () => {
    const text = makeDoc(100)
    const container = createReadingContainer()
    stubClientHeight(container, 400)
    const view = new VirtualReadingView(container, { bufferPx: 600 })
    view.setDocument(text)
    expect(container.querySelectorAll(`.${READING_CLASS_NAMES.block}`).length).toBe(28)
    // 屏外块既无内容节点也无 display:none 的隐藏副本
    expect(container.children.length).toBe(30)
  })

  it('滚动后重挂窗口：旧窗口外块回收、新进入块创建，解析次数不增', () => {
    const text = makeDoc(100)
    const container = createReadingContainer()
    stubClientHeight(container, 400)
    const view = new VirtualReadingView(container, { bufferPx: 600 })
    view.setDocument(text)
    const firstElements = Array.from(
      container.querySelectorAll<HTMLElement>(`.${READING_CLASS_NAMES.block}`),
    )
    container.scrollTop = 2000
    view.updateNow()
    // 36px × 100 块：scrollTop 2000 → 窗口 [1400,3000) → 块 38..83（46 块）
    const blocks = splitReadingBlocks(text)
    const expected = computeMountWindow(blockTops(Array.from({ length: 100 }, () => 36)), 2000, 400, 600)!
    expect(mountedStarts(container)).toEqual(
      blocks.slice(expected.first, expected.last + 1).map((b) => String(b.start)),
    )
    // 旧窗口内仍在新窗口的块（38..24 无交集——本次窗口整体平移）……
    // 窗口 [0,24] 与 [38,83] 不相交：首屏元素应全部被回收
    for (const el of firstElements) {
      expect(container.contains(el)).toBe(false)
    }
    expect(container.querySelectorAll(`.${READING_CLASS_NAMES.block}`).length).toBe(
      expected.last - expected.first + 1,
    )
    // 滚动不重复解析（解析与挂载分离的核心断言）
    expect(view.getStats().parseCount).toBe(1)
    container.scrollTop = 800
    view.updateNow()
    container.scrollTop = 3000
    view.updateNow()
    expect(view.getStats().parseCount).toBe(1)
  })

  it('重复脚注与定义不必同时挂载，窗口回收后仍能取得完整提示', () => {
    const container = createReadingContainer()
    stubClientHeight(container, 400)
    const view = new VirtualReadingView(container, { bufferPx: 100 })
    const text = '首处[^x]\n\n' + makeDoc(100) + '\n次处[^x]\n\n[^x]: 一条**注释**'
    const ref = () => container.querySelector('.vsidian-footnote-ref')
    try {
      view.setDocument(text)
      const first = ref()!
      expect(container.querySelector('.vsidian-footnotes')).toBeNull()
      expect(first.getAttribute('data-tooltip')).toBe('一条**注释**')
      view.scrollToOffset(text.indexOf('次处'))
      expect(container.contains(first)).toBe(false)
      expect(ref()?.getAttribute('data-tooltip')).toBe('一条**注释**')
      view.scrollToOffset(0)
      expect(ref()?.getAttribute('data-tooltip')).toBe('一条**注释**')
    } finally {
      view.dispose()
    }
  })

  it('长文末窗滚动：高度未变时只访问窗口与二分落点，不遍历全表', () => {
    const n = 50_000
    const container = createReadingContainer()
    stubClientHeight(container, 20 * 36)
    const view = new VirtualReadingView(container, { bufferPx: 20 * 36 })
    const blocks = Array.from({ length: n }, (_, i) => ({
      kind: 'paragraph' as const, start: 3 * i, end: 3 * i + 1, html: '<p>x</p>',
    }))
    view.setDocument('x\n\n'.repeat(n), { blocks })
    const tables = view as unknown as { heights: number[]; tops: number[] }
    let reads = 0
    const countReads: ProxyHandler<number[]> = {
      get(target, key, receiver) {
        if (typeof key === 'string' && /^\d+$/.test(key)) reads++
        return Reflect.get(target, key, receiver)
      },
    }
    tables.heights = new Proxy(tables.heights, countReads)
    tables.tops = new Proxy(tables.tops, countReads)
    container.scrollTop = (n - 20) * 36
    view.updateNow()
    expect(view.getStats().mountedBlocks).toBe(40)
    expect(view.currentAnchor()).toBe(blocks[n - 20]!.start)
    expect(reads).toBeLessThan(40 * 4 + 5 * Math.ceil(Math.log2(n)))
    view.dispose()
  })

  it('窗口重叠平移：保留块元素身份稳定（不重建）', () => {
    const text = makeDoc(100)
    const container = createReadingContainer()
    stubClientHeight(container, 400)
    const view = new VirtualReadingView(container, { bufferPx: 600 })
    view.setDocument(text)
    const before = Array.from(
      container.querySelectorAll<HTMLElement>(`.${READING_CLASS_NAMES.block}`),
    )
    container.scrollTop = 500 // 窗口 [0,1500) → 块 0..41：重叠扩展
    view.updateNow()
    const after = Array.from(
      container.querySelectorAll<HTMLElement>(`.${READING_CLASS_NAMES.block}`),
    )
    // 旧窗口块 0..24 全部保留（元素身份不变），新挂载块 25..41
    for (const el of before) {
      expect(after).toContain(el)
    }
    expect(after.length).toBe(42)
  })

  it('挂载后回填实测高度并重估未测块：spacer 按实测收敛（估计 36 → 实测 40）', () => {
    heightSpy.mockReturnValue(40)
    const text = makeDoc(100)
    const container = createReadingContainer()
    stubClientHeight(container, 400)
    const view = new VirtualReadingView(container, { bufferPx: 600 })
    view.setDocument(text)
    // 窗口按估计 36 计算（块 0..27）；实测外高 40 → 标定行高 (40-12)/1=28
    // → 漂移 >2% 触发未测块重估（1×28+12=40）→ 底部 spacer = 72 块 × 40
    const children = Array.from(container.children)
    expect((children[children.length - 1]! as HTMLElement).style.height).toBe(`${72 * 40}px`)
    expect(view.getStats().mountedBlocks).toBe(28)
  })

  it('回收块保留最后实测高度（估计不再回退）', () => {
    heightSpy.mockReturnValue(40)
    const text = makeDoc(100)
    const container = createReadingContainer()
    stubClientHeight(container, 400)
    const view = new VirtualReadingView(container, { bufferPx: 600 })
    view.setDocument(text)
    // 首屏块 0..27 实测 40；滚动到中部：已测块以 40 计入顶部 spacer，
    // 严格大于全估计（36）基线——实测回填在回收后仍保留
    container.scrollTop = 2000
    view.updateNow()
    const blocks = splitReadingBlocks(text)
    const spacerTop = container.querySelector<HTMLElement>(`.${READING_CLASS_NAMES.spacerTop}`)!
    const topPx = Number.parseFloat(spacerTop.style.height)
    const firstStart = mountedStarts(container)[0]!
    const firstIdx = blocks.findIndex((b) => String(b.start) === firstStart)
    expect(firstIdx).toBeGreaterThan(0)
    expect(topPx).toBeGreaterThan(firstIdx * 36)
  })

  it('无布局（clientHeight=0）：回退全量渲染，锚点语义与 #6 一致', () => {
    const text = makeDoc(50)
    const container = createReadingContainer()
    stubClientHeight(container, 0)
    const view = new VirtualReadingView(container, { bufferPx: 600 })
    view.setDocument(text)
    const stats = view.getStats()
    expect(stats.virtualized).toBe(false)
    expect(stats.mountedBlocks).toBe(50)
    expect(stats.parseCount).toBe(1)
    // 全量回退路径复用 #6 的 DOM 查询语义
    expect(view.anchorStartFor(text.length)).not.toBeNull()
    expect(view.currentAnchor()).toBe(Number(splitReadingBlocks(text)[0]!.start))
  })
})

describe('VirtualReadingView：源锚点定位（屏外目标）', () => {
  let heightSpy: ReturnType<typeof vi.spyOn>
  beforeEach(() => {
    heightSpy = vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(36)
  })
  afterEach(() => {
    heightSpy.mockRestore()
  })

  it('anchorStartFor 对屏外 offset 返回其块 start（基于块模型，不依赖 DOM）', () => {
    const text = makeDoc(100)
    const container = createReadingContainer()
    stubClientHeight(container, 400)
    const view = new VirtualReadingView(container, { bufferPx: 600 })
    view.setDocument(text)
    const blocks = splitReadingBlocks(text)
    const far = blocks[90]!
    expect(view.anchorStartFor(far.start + 2)).toBe(far.start)
    // 缝隙 floor 语义
    expect(view.anchorStartFor(blocks[30]!.end + 1)).toBe(blocks[30]!.start)
  })

  it('scrollToSrcStart 滚动到屏外块估计位置并挂载该块', () => {
    const text = makeDoc(100)
    const container = createReadingContainer()
    stubClientHeight(container, 400)
    const view = new VirtualReadingView(container, { bufferPx: 600 })
    view.setDocument(text)
    const blocks = splitReadingBlocks(text)
    const target = blocks[90]!
    view.scrollToSrcStart(target.start)
    // 估计位置：36px/块 → scrollTop = 90×36
    expect(container.scrollTop).toBe(90 * 36)
    const starts = mountedStarts(container)
    expect(starts).toContain(String(target.start))
    // 目标块位于窗口内（可见 + 缓冲）
    const idx = starts.indexOf(String(target.start))
    expect(idx).toBeGreaterThan(0)
    expect(view.getStats().parseCount).toBe(1)
  })

  it('currentAnchor 返回视口顶相交块的源 start（模型版锚点）', () => {
    const text = makeDoc(100)
    const container = createReadingContainer()
    stubClientHeight(container, 400)
    const view = new VirtualReadingView(container, { bufferPx: 600 })
    view.setDocument(text)
    const blocks = splitReadingBlocks(text)
    container.scrollTop = 36 * 10
    view.updateNow()
    expect(view.currentAnchor()).toBe(blocks[10]!.start)
  })

  it('scrollToOffset：offset → 锚点块 → 滚动（#10 查找跳转的定位链）', () => {
    const text = makeDoc(100)
    const container = createReadingContainer()
    stubClientHeight(container, 400)
    const view = new VirtualReadingView(container, { bufferPx: 600 })
    view.setDocument(text)
    const blocks = splitReadingBlocks(text)
    view.scrollToOffset(blocks[70]!.start + 3)
    expect(view.currentAnchor()).toBe(blocks[70]!.start)
    expect(mountedStarts(container)).toContain(String(blocks[70]!.start))
  })

  it.each(['before-frame', 'before-task', 'superseded', 'layout-only'] as const)(
    '延迟定位校准尊重新滚动意图，并保留自身布局校正（#294：%s）', (timing) => {
    vi.useFakeTimers()
      const frames = new Map<number, FrameRequestCallback>()
      let frameId = 0
      vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
        frames.set(++frameId, callback)
        return frameId
      })
      vi.stubGlobal('cancelAnimationFrame', (id: number) => frames.delete(id))
      const text = makeDoc(100)
      const container = createReadingContainer()
      stubClientHeight(container, 400)
      let layoutShift = 0
      let blockHeight = 36
      const rectSpy = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
        if (this === container) return new DOMRect(0, 0, 600, 400)
        const start = Number(this.dataset['vsidianSrcStart'])
        const index = (text.slice(0, start).match(/\n\n/g) ?? []).length
        return new DOMRect(0, index * blockHeight - container.scrollTop + layoutShift, 600, blockHeight)
      })
      const view = new VirtualReadingView(container, { bufferPx: 600 })
      const flushFrame = (runTasks = true) => {
        const callbacks = [...frames.values()]
        frames.clear()
        callbacks.forEach(callback => callback(0))
        if (runTasks) vi.runOnlyPendingTimers()
      }
      try {
        view.setDocument(text)
        view.scrollToOffset(text.indexOf('第 90 段'))
        expect(container.scrollTop).toBe(90 * 36)
        if (timing === 'layout-only') {
          // 没有新滚动意图：同步实测先校正位置，延迟校准仍应抵消剩余布局位移。
          layoutShift = 12
          blockHeight = 37
          heightSpy.mockReturnValue(37)
          view.updateNow()
          flushFrame()
          flushFrame()
          expect(container.scrollTop).toBe(90 * 37 + 12)
        } else if (timing === 'superseded') {
          flushFrame(false)
          view.scrollToOffset(text.indexOf('第 80 段'))
          vi.runOnlyPendingTimers()
          expect(container.scrollTop).toBe(80 * 36)
          flushFrame()
          expect(container.scrollTop).toBe(80 * 36)
        } else {
          if (timing === 'before-task') flushFrame(false)
          // 浏览器先写入 scrollTop，再异步派发 scroll；旧校准可能夹在两者之间。
          container.scrollTop = 0
          if (timing === 'before-task') vi.runOnlyPendingTimers()
          else flushFrame()
          view.handleScroll()
          flushFrame()
          expect(container.scrollTop).toBe(0)
          expect(mountedStarts(container)).toContain('0')
        }
      } finally {
        view.dispose()
        rectSpy.mockRestore()
        vi.unstubAllGlobals()
        vi.useRealTimers()
      }
    })
    },
  )

describe('VirtualReadingView：动态尺寸变化与生命周期', () => {
  let heightSpy: ReturnType<typeof vi.spyOn>
  beforeEach(() => {
    heightSpy = vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(36)
  })
  afterEach(() => {
    heightSpy.mockRestore()
  })

  it('图片尺寸变化：上方内容增高由滚动补偿，锚点块视觉位置稳定（#7 核心机制）', async () => {
    // offsetHeight 桩：含注入 img 的块按 img 高度叠加（模拟真实布局增长）
    heightSpy.mockImplementation(function (this: HTMLElement) {
      const img = this.querySelector?.('img') as HTMLElement | null
      const extra = img ? Number.parseFloat(img.style.height) || 0 : 0
      return 36 + extra
    })
    const text = makeDoc(400)
    const container = createReadingContainer()
    stubClientHeight(container, 400)
    const view = new VirtualReadingView(container, { bufferPx: 600 })
    view.setDocument(text)
    const blocks = splitReadingBlocks(text)
    const anchor = blocks[201]!
    view.scrollToSrcStart(anchor.start)
    const scrollTopBefore = container.scrollTop
    expect(view.currentAnchor()).toBe(anchor.start)
    // 图片注入到锚点上方 10 块：20px → 240px（延迟 20ms；jsdom 无 RO，
    // 由注入方调度的兜底 update 驱动实测与补偿）
    view.injectTestImage(blocks[191]!.start, 20, 240, 20)
    await new Promise((r) => setTimeout(r, 200)) // 尺寸变化 + rAF 窗口重算
    // 上方内容共增高 240px（初始 20 + 增长 220）：scrollTop 平移补偿同量，
    // 锚点块保持视口顶块——视觉位置不变（源位置锚点稳定的核心机制）
    expect(container.scrollTop).toBeCloseTo(scrollTopBefore + 240, 0)
    expect(view.currentAnchor()).toBe(anchor.start)
    expect(view.getStats().parseCount).toBe(1)
    view.dispose()
  })

  it('injectTestImage：向指定块注入空 src 图片元素（集成测试的尺寸变化载体）', () => {
    const text = makeDoc(100)
    const container = createReadingContainer()
    stubClientHeight(container, 400)
    const view = new VirtualReadingView(container, { bufferPx: 600 })
    view.setDocument(text)
    const blocks = splitReadingBlocks(text)
    view.injectTestImage(blocks[2]!.start, 20, 240, 60000)
    const img = container.querySelector<HTMLImageElement>(
      `.${READING_CLASS_NAMES.block} img`,
    )
    expect(img).not.toBeNull()
    expect(img!.style.height).toBe('20px')
    expect(img!.getAttribute('src')).toBe('') // 空 src：CSP 拦截加载，无网络请求
    expect(img!.style.display).toBe('block') // 块级替换元素：布局尺寸确定
    view.dispose()
  })

  it('setDocument 重入：文本变更后重建块模型（外部变更重建路径）', () => {
    const container = createReadingContainer()
    stubClientHeight(container, 400)
    const view = new VirtualReadingView(container, { bufferPx: 600 })
    view.setDocument(makeDoc(100))
    expect(view.getStats().parseCount).toBe(1)
    view.setDocument('新文本\n')
    expect(view.getStats().parseCount).toBe(2)
    expect(view.getStats().totalBlocks).toBe(1)
    expect(mountedStarts(container)).toHaveLength(1)
    view.dispose()
  })

  it('dispose 后容器清空且不再持有引用', () => {
    const container = createReadingContainer()
    stubClientHeight(container, 400)
    const view = new VirtualReadingView(container, { bufferPx: 600 })
    view.setDocument(makeDoc(100))
    view.dispose()
    expect(container.children.length).toBe(0)
  })
})

describe('C-9：setDocument 重建时解除对旧挂载元素的观察', () => {
  it('清空挂载元素前逐个 unobserve，不留游离观察引用', () => {
    const observe = vi.fn()
    const unobserve = vi.fn()
    class StubObserver {
      observe = observe
      unobserve = unobserve
      disconnect(): void {}
    }
    vi.stubGlobal('ResizeObserver', StubObserver)
    try {
      const heightSpy = vi
        .spyOn(HTMLElement.prototype, 'offsetHeight', 'get')
        .mockReturnValue(36)
      const container = createReadingContainer()
      stubClientHeight(container, 400)
      const view = new VirtualReadingView(container, { bufferPx: 600 })
      view.setDocument(makeDoc(100))
      const blockObservations = observe.mock.calls.filter(
        (args) => args[0] !== container,
      ).length
      expect(blockObservations).toBeGreaterThan(0)
      expect(unobserve.mock.calls.length).toBe(0)
      // 重建：旧挂载块元素必须先逐个解除观察（observer 对元素是强引用，
      // 直接丢弃会阻碍回收并可能触发对游离节点的回调）
      view.setDocument(makeDoc(50))
      expect(unobserve.mock.calls.length).toBe(blockObservations)
      heightSpy.mockRestore()
    } finally {
      vi.unstubAllGlobals()
    }
  })
})

// #219 悬停局部预览：setDocument 的可选 range 过滤——切块在全文上做
// （保留全文解析上下文，不丢章节外引用式链接定义），范围选取在切块后按
// 块区间求交（跨界块整块保留，不孤立解析截取字符串）。range 为 LF 坐标
// （宿主 hoverDocAccess 经 NewlineCoordinator 换算后随载荷下发）。
// P2-03（#280，ADR-0011）：引用内容不再按区间过滤——标题/块引用全文
// 可达，锚点只作初始定位（由调用方经 scrollToSrcStart 执行）。本组改钉
// 全文装载契约：setDocument 恒渲染全文块表，多行块整块语义不变。
describe('VirtualReadingView：全文装载（P2-03 全文可达，原 #219 局部过滤退役）', () => {
  const SECTION_TEXT = [
    '# 顶部标题',
    '',
    '顶部段。',
    '',
    '## 章节甲',
    '',
    '甲段一。',
    '',
    '- 列表项一',
    '- 列表项二',
    '',
    '| a | b |',
    '|---|---|',
    '| 1 | 2 |',
    '',
    '```js',
    'const x = 1',
    '```',
    '',
    '## 章节乙',
    '',
    '乙段。',
    '',
  ].join('\n')

  it('无布局回退路径：全文块表全量渲染（锚点前后的内容都在场）', () => {
    const container = createReadingContainer()
    stubClientHeight(container, 0) // 无布局：全量渲染全文块
    const view = new VirtualReadingView(container)
    view.setDocument(SECTION_TEXT)
    const expected = splitReadingBlocks(SECTION_TEXT).map((b) => String(b.start))
    expect(expected.length).toBeGreaterThan(3)
    expect(mountedStarts(container)).toEqual(expected)
    expect(container.querySelector('.vsidian-reading-heading-2')?.textContent).toContain('章节甲')
    expect(container.textContent).toContain('顶部段')
    expect(container.textContent).toContain('乙段')
  })

  it('多行块整块保留：列表、表格、围栏不被截成首行', () => {
    const container = createReadingContainer()
    stubClientHeight(container, 0)
    const view = new VirtualReadingView(container)
    view.setDocument(SECTION_TEXT)
    const listEl = container.querySelector('.vsidian-reading-block ul, .vsidian-reading-block ol')
    expect(listEl?.querySelectorAll('li').length, '列表两项整取').toBe(2)
    const tableEl = container.querySelector('.vsidian-reading-block table')
    expect(tableEl?.querySelectorAll('tbody tr').length, '表格数据行整取').toBe(1)
    expect(tableEl?.querySelectorAll('thead th').length).toBe(2)
    const codeEl = container.querySelector('.vsidian-reading-block pre')
    expect(codeEl?.textContent, '围栏代码行整取（非仅首行）').toContain('const x = 1')
  })

  it('布局可用路径：虚拟化窗口基于全文块表（总块数为全文块数）', () => {
    const heightSpy = vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(36)
    try {
      const container = createReadingContainer()
      stubClientHeight(container, 400)
      const view = new VirtualReadingView(container, { bufferPx: 100000 }) // 大缓冲挂全部窗口内块
      view.setDocument(SECTION_TEXT)
      const stats = view.getStats()
      const expectedCount = splitReadingBlocks(SECTION_TEXT).length
      expect(stats.totalBlocks).toBe(expectedCount)
      expect(stats.virtualized).toBe(true)
      expect(mountedStarts(container).length).toBe(expectedCount)
    } finally {
      heightSpy.mockRestore()
    }
  })

  it('既有全文装载不受影响（缺省形态回归）', () => {
    const container = createReadingContainer()
    stubClientHeight(container, 0)
    const view = new VirtualReadingView(container)
    view.setDocument(SECTION_TEXT)
    expect(mountedStarts(container).length).toBe(splitReadingBlocks(SECTION_TEXT).length)
  })
})

describe('VirtualReadingView：外部滚动宿主（#243）', () => {
  it('外层滚动区内已测块的图片迟到增高，保持下方锚点', async () => {
    const heightSpy = vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function (this: HTMLElement) {
      const img = this.querySelector?.('img') as HTMLElement | null
      return 36 + (img ? Number.parseFloat(img.style.height) || 0 : 0)
    })
    try {
      const scrollEl = document.createElement('div')
      const contentEl = createReadingContainer()
      scrollEl.appendChild(contentEl)
      stubClientHeight(scrollEl, 400)
      const view = new VirtualReadingView(contentEl, { scrollEl, bufferPx: 600 })
      const text = makeDoc(400)
      const blocks = splitReadingBlocks(text)
      view.setDocument(text)
      view.scrollToSrcStart(blocks[201]!.start)
      const before = scrollEl.scrollTop
      expect(view.injectTestImage(blocks[191]!.start, 20, 240, 20)).toBe(true)
      await new Promise((resolve) => setTimeout(resolve, 200))
      expect(scrollEl.scrollTop).toBeCloseTo(before + 240, 0)
      expect(view.currentAnchor()).toBe(blocks[201]!.start)
      view.dispose()
    } finally {
      heightSpy.mockRestore()
    }
  })

  it('外层宿主尚未入布局时延迟挂载，出现视口后只创建首屏窗口', () => {
    const heightSpy = vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(36)
    try {
      const scrollEl = document.createElement('div')
      const contentEl = createReadingContainer()
      scrollEl.appendChild(contentEl)
      stubClientHeight(scrollEl, 0)
      const view = new VirtualReadingView(contentEl, { scrollEl })
      view.setDocument(makeDoc(1000))
      expect(view.getStats().mountedBlocks).toBe(0)
      stubClientHeight(scrollEl, 400)
      view.updateNow()
      expect(view.getStats().virtualized).toBe(true)
      expect(view.getStats().mountedBlocks).toBeLessThan(100)
      view.dispose()
    } finally {
      heightSpy.mockRestore()
    }
  })

  it('内容容器无独立视口时由外层滚动宿主驱动中段窗口，滚动不重新解析', () => {
    const heightSpy = vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(36)
    try {
      const scrollEl = document.createElement('div')
      const contentEl = createReadingContainer()
      scrollEl.appendChild(contentEl)
      stubClientHeight(scrollEl, 400)
      stubClientHeight(contentEl, 0)
      const view = new VirtualReadingView(contentEl, { scrollEl, bufferPx: 100 })
      const text = makeDoc(1000)
      const target = splitReadingBlocks(text)[500]!
      view.setDocument(text)
      expect(view.getStats().virtualized).toBe(true)
      expect(view.getStats().mountedBlocks).toBeLessThan(100)
      scrollEl.scrollTop = 500 * 36
      view.updateNow()
      expect(mountedStarts(contentEl)).toContain(String(target.start))
      expect(view.getStats().parseCount).toBe(1)
      expect(view.getScrollObservation().scrollTop).toBe(scrollEl.scrollTop)
      view.dispose()
    } finally {
      heightSpy.mockRestore()
    }
  })
})

// #259 长文档滚不到底：漂移重估的判据必须是「从未实测」（measured）而非
// 「当前未挂载」（elements）——后者会把已实测但被回收的块高度换回估计值，
// 与文件头「回收后保留实测」契约矛盾。区域异质高度（前段高、后段矮）使
// 标定中位数随窗口样本摆动，每次摆动都覆写回收带的实测值，稳定化平移
// 把高度表抖动转译成对用户滚轮的回吐（恒差的来源）。同质文档（估计恰等
// 实测）掩盖了该缺陷——现有「回收块保留最后实测高度」用例全绿的原因。
describe('VirtualReadingView：长文档滚动到底（#259 恒差）', () => {
  /** 区域异质高度桩：块序 < highCount 的块 highPx、其余 lowPx（按块元素
   *  的 data-vsidian-src-start 查表；非块元素返回基准 36） */
  function stubRegionalHeights(text: string, highCount: number, highPx: number, lowPx: number) {
    const blocks = splitReadingBlocks(text)
    const byStart = new Map(
      blocks.map((b, i) => [String(b.start), i < highCount ? highPx : lowPx] as const),
    )
    return vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(
      function (this: HTMLElement) {
        const s = this.dataset?.['vsidianSrcStart']
        const h = s != null ? byStart.get(s) : undefined
        return h ?? 36
      },
    )
  }

  it('漂移重估不覆写已实测回收块：spacerTop 按实测值累计（覆写钉）', () => {
    const text = makeDoc(100)
    const heightSpy = stubRegionalHeights(text, 50, 80, 40)
    try {
      const container = createReadingContainer()
      stubClientHeight(container, 400)
      const view = new VirtualReadingView(container, { bufferPx: 600 })
      view.setDocument(text)
      // 首窗 0..27 实测 80、标定 64、未测块 28..99 重估 76；跳到尾段：
      // 窗口 82..99 实测 40 → 标定翻转到 28（drift 56%）→ 触发重估。
      // 已实测回收的块 0..27（曾测 80）必须保留实测值。
      container.scrollTop = 7000
      view.updateNow()
      const spacerTop = container.querySelector<HTMLElement>(`.${READING_CLASS_NAMES.spacerTop}`)!
      // 期望：实测 80 的 0..27 保留 + 从未实测的 28..81 按新标定重估（40）
      // 覆写缺陷下：0..81 全被换回估计 40 → spacerTop = 40×82 = 3280
      expect(Number.parseFloat(spacerTop.style.height)).toBe(80 * 28 + 40 * 54)
      view.dispose()
    } finally {
      heightSpy.mockRestore()
    }
  })

  it('晋升路径回填 measured：隐藏期全量渲染 → 可见晋升后 drift 重估不覆写晋升实测块', () => {
    const text = makeDoc(100)
    const heightSpy = stubRegionalHeights(text, 50, 80, 40)
    try {
      const container = createReadingContainer()
      stubClientHeight(container, 0) // 隐藏期：无布局回退全量渲染
      const view = new VirtualReadingView(container, { bufferPx: 600 })
      view.setDocument(text)
      expect(view.getStats().virtualized).toBe(false)
      stubClientHeight(container, 400)
      view.updateNow() // 可见：promoteToVirtual 实测全部块后按窗口收缩
      // 晋升实测（前 50 块 80、后 50 块 40，总高 6000）必须入册 measured：
      // 随后首窗 0..12 实测 80 → 标定 68 钳到 64 → drift 触发重估，已实测的
      // 屏外块 50..99（曾测 40）不得被估计值覆写——spacerBottom =
      // 6000 − tops[13]=1040。缺回填时 13..99 全被换回估计 76 → 6612。
      const children = Array.from(container.children)
      const spacerBottom = children[children.length - 1]! as HTMLElement
      expect(spacerBottom.classList.contains(READING_CLASS_NAMES.spacerBottom)).toBe(true)
      expect(Number.parseFloat(spacerBottom.style.height)).toBe(6000 - 1040)
      view.dispose()
    } finally {
      heightSpy.mockRestore()
    }
  })

  it('连续滚动净位移单调前进不被稳定化回拉，末块进入挂载窗口（净位移钉）', () => {
    const text = makeDoc(100)
    const heightSpy = stubRegionalHeights(text, 50, 80, 40)
    try {
      const container = createReadingContainer()
      stubClientHeight(container, 400)
      const view = new VirtualReadingView(container, { bufferPx: 600 })
      view.setDocument(text)
      // 滚轮式连续滚动：每轮 +60px。滚动路径连续覆盖 → 视口锚点上方
      // 的块全部实测过；标定在中段分界处翻转时，重估只应影响从未实测
      // 的块 → tops[锚点] 不变 → 稳定化平移为零。覆写缺陷下锚点上方
      // 已测块被换回估计值，净位移被回吐钉死在分界附近。
      for (let i = 0; i < 140; i++) {
        container.scrollTop += 60
        view.updateNow()
        // 容忍单轮内样式抖动 ±120（两轮步长），不允许净回退
        expect(container.scrollTop, `第 ${i} 轮滚动后 scrollTop`).toBeGreaterThan(
          (i + 1) * 60 - 120,
        )
      }
      // 文档模型总高 80×50 + 40×50 = 6000：140×60 后窗口应覆盖末块
      const blocks = splitReadingBlocks(text)
      expect(mountedStarts(container).at(-1)).toBe(
        String(blocks[blocks.length - 1]!.start),
      )
      view.dispose()
    } finally {
      heightSpy.mockRestore()
    }
  })
})

// PR #268 审查 P1-2：容器横向宽度显著变化（拆分窗口、侧栏开合、
// --file-line-width 变更）会改变全部块的真实高度。若 measured 只在
// setDocument/clearDocument 清空，曾实测但已回收的块将永久保留旧宽度的
// 实测值——高度表在旧宽/新宽值之间混杂，spacer 与 tops 失真直到用户逐段
// 滚过重新实测。修复口径：RO 回调记录容器 contentRect.width，相对变化
// >2%（与 drift 阈值同族）只置旗（回调内不改共享状态），measureAndStabilize
// 消费时清空 measured——窗口内块照常实测回填，回收块交由 drift 重估刷成
// 新标定估计。只比宽度：纵向尺寸变化（窗口差分/图片晚到）与宽度非正
// （隐藏周期）都不置旗，纯滚动路径零影响。
describe('VirtualReadingView：容器宽度变化实测失效（P1-2）', () => {
  it('宽度显著变化后：回收块的旧宽度实测值被重估替换（RO 置旗 → 下轮更新清空实测集）', () => {
    const text = makeDoc(100)
    const blocks = splitReadingBlocks(text)
    // 可变区域高度桩：宽度变化 = 全部块真实高度同步变化（此处整体变矮，
    // 方向不影响机制验证）
    const heightsByStart = new Map<string, number>()
    const setRegional = (highPx: number, lowPx: number): void => {
      blocks.forEach((b, i) => heightsByStart.set(String(b.start), i < 50 ? highPx : lowPx))
    }
    setRegional(80, 40)
    let roCallback: ((entries: { target: Element; contentRect: { width: number } }[]) => void) | null = null
    vi.stubGlobal('ResizeObserver', class {
      constructor(cb: (entries: { target: Element; contentRect: { width: number } }[]) => void) {
        roCallback = cb
      }
      observe(): void {}
      unobserve(): void {}
      disconnect(): void {}
    })
    const heightSpy = vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(
      function (this: HTMLElement) {
        const s = this.dataset?.['vsidianSrcStart']
        const h = s != null ? heightsByStart.get(s) : undefined
        return h ?? 36
      },
    )
    try {
      const container = createReadingContainer()
      stubClientHeight(container, 400)
      const view = new VirtualReadingView(container, { bufferPx: 600 })
      expect(roCallback).not.toBeNull()
      const fireWidth = (w: number): void => {
        roCallback!([{ target: container, contentRect: { width: w } }])
      }
      fireWidth(800) // 初始宽度入册（不置旗）
      view.setDocument(text)
      // 首窗 0..27 实测 80；跳到尾段 82..99 实测 40，曾实测的 0..27 保留
      container.scrollTop = 7000
      view.updateNow()
      const spacerTop = container.querySelector<HTMLElement>(`.${READING_CLASS_NAMES.spacerTop}`)!
      expect(Number.parseFloat(spacerTop.style.height)).toBe(80 * 28 + 40 * 54)
      // 宽度变化 51% > 2% + 全部块真实高度变矮（80/40 → 96/48 的矮档）
      setRegional(96, 48)
      fireWidth(392)
      view.updateNow()
      // 修复：实测集被清空 → 本轮窗口实测 48 → 标定 36 → drift 28.6% →
      // 回收块（含曾实测 80 的 0..27）全部重估 48——高度表统一 48 步长，
      // spacerTop = 首挂块序 × 48。
      // 缺陷：0..27 保留旧宽度实测 80 → spacerTop 含 28×80 段 ≠ 序 × 48
      const starts = mountedStarts(container)
      const firstIdx = blocks.findIndex((b) => String(b.start) === starts[0])
      expect(firstIdx).toBeGreaterThan(0)
      expect(Number.parseFloat(spacerTop.style.height)).toBe(firstIdx * 48)
      view.dispose()
    } finally {
      heightSpy.mockRestore()
      vi.unstubAllGlobals()
    }
  })

  it('宽度未显著变化（纯纵向 resize / 隐藏周期）不置旗：实测值不受影响', () => {
    const text = makeDoc(100)
    const blocks = splitReadingBlocks(text)
    const heightsByStart = new Map<string, number>()
    blocks.forEach((b, i) => heightsByStart.set(String(b.start), i < 50 ? 80 : 40))
    let roCallback: ((entries: { target: Element; contentRect: { width: number } }[]) => void) | null = null
    vi.stubGlobal('ResizeObserver', class {
      constructor(cb: (entries: { target: Element; contentRect: { width: number } }[]) => void) {
        roCallback = cb
      }
      observe(): void {}
      unobserve(): void {}
      disconnect(): void {}
    })
    const heightSpy = vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(
      function (this: HTMLElement) {
        const s = this.dataset?.['vsidianSrcStart']
        const h = s != null ? heightsByStart.get(s) : undefined
        return h ?? 36
      },
    )
    try {
      const container = createReadingContainer()
      stubClientHeight(container, 400)
      const view = new VirtualReadingView(container, { bufferPx: 600 })
      const fireWidth = (w: number): void => {
        roCallback!([{ target: container, contentRect: { width: w } }])
      }
      fireWidth(800) // 初始宽度入册
      view.setDocument(text)
      container.scrollTop = 7000
      view.updateNow()
      // 与 #259 覆写钉同口径：曾实测 80 的 0..27 保留 + 回收带重估 40
      const spacerTop = container.querySelector<HTMLElement>(`.${READING_CLASS_NAMES.spacerTop}`)!
      expect(Number.parseFloat(spacerTop.style.height)).toBe(80 * 28 + 40 * 54)
      // 再跑一轮 updateNow 让滚动锚定平移后的窗口收敛（此后无 RO 触发
      // 时窗口与高度表稳定），取稳定基线
      view.updateNow()
      const settledTop = Number.parseFloat(spacerTop.style.height)
      const settledScrollTop = container.scrollTop
      // 纵向 resize（宽度不变）与隐藏（宽度 0，不入册）都不置旗：实测集
      // 不被清空，布局模型零变化——纯滚动/窗口差分路径零影响的回归钉
      fireWidth(800)
      fireWidth(0)
      fireWidth(800)
      view.updateNow()
      expect(Number.parseFloat(spacerTop.style.height)).toBe(settledTop)
      expect(container.scrollTop).toBe(settledScrollTop)
      view.dispose()
    } finally {
      heightSpy.mockRestore()
      vi.unstubAllGlobals()
    }
  })
})

// #258 根因侧契约：reorderChildren 必须是最小移动（reconciliation 式）。
// 根因（第一轮七轮浏览器取证实证）：外层滚轮 → 主视图窗口差分
// windowChanged → reorderChildren 无条件 appendChild 全部挂载块（含
// spacer）→ 表格块根 div 被移动 → Chromium 表格布局重排静默重置 td 内
// 滚动容器的 scrollTop（无 scroll 事件、无 JS 写入；table-layout:fixed /
// contain / will-change 等 CSS 缓解全部实测无效）。最小移动后，块集合
// 与块序不变的窗口平移不再移动既有块 → 不触发表格重排 → 格内嵌入卡
// 内层滚动全程稳定（不再依赖第一轮 120ms 停歇恢复兜底）。
// 断言方式：spy container 的 appendChild/insertBefore 计数。同序
// appendChild 后每个节点的兄弟引用不变，「兄弟链不变」式断言抓不住
// 重排——移动动作本身（每次移动都可能触发 Chromium 表格重排）才是
// 要消灭的对象，必须数 DOM 移动次数。
describe('VirtualReadingView：窗口差分重排最小移动（#258）', () => {
  let heightSpy: ReturnType<typeof vi.spyOn>
  beforeEach(() => {
    heightSpy = vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(36)
  })
  afterEach(() => {
    heightSpy.mockRestore()
  })

  function setup(text: string) {
    const container = createReadingContainer()
    stubClientHeight(container, 400)
    const view = new VirtualReadingView(container, { bufferPx: 600 })
    view.setDocument(text)
    const appendSpy = vi.spyOn(container, 'appendChild')
    const insertSpy = vi.spyOn(container, 'insertBefore')
    /** 清零移动计数（多段滚动的用例在断言目标轮之前调用） */
    const resetMoves = (): void => {
      appendSpy.mockClear()
      insertSpy.mockClear()
    }
    /** els 中任一节点被 appendChild/insertBefore 移动的次数 */
    const movedInto = (els: HTMLElement[]): number => {
      let n = 0
      for (const [node] of appendSpy.mock.calls) {
        if (els.includes(node as HTMLElement)) n += 1
      }
      for (const [node] of insertSpy.mock.calls) {
        if (els.includes(node as HTMLElement)) n += 1
      }
      return n
    }
    const blockEls = (): HTMLElement[] =>
      Array.from(container.querySelectorAll<HTMLElement>(`.${READING_CLASS_NAMES.block}`))
    const spacerTop = (): HTMLElement =>
      container.querySelector<HTMLElement>(`.${READING_CLASS_NAMES.spacerTop}`)!
    const spacerBottom = (): HTMLElement =>
      container.querySelector<HTMLElement>(`.${READING_CLASS_NAMES.spacerBottom}`)!
    return { container, view, movedInto, resetMoves, blockEls, spacerTop, spacerBottom }
  }

  /** 终态 DOM 结构钉：块按序 + spacerTop 恒在首、spacerBottom 恒在末 */
  function expectLayout(container: HTMLElement, text: string, first: number, last: number) {
    const blocks = splitReadingBlocks(text)
    expect(mountedStarts(container)).toEqual(
      blocks.slice(first, last + 1).map((b) => String(b.start)),
    )
    const children = Array.from(container.children)
    expect(children[0]!.classList.contains(READING_CLASS_NAMES.spacerTop)).toBe(true)
    const spacerBottomEl = children[children.length - 1]!
    expect(spacerBottomEl.classList.contains(READING_CLASS_NAMES.spacerBottom)).toBe(true)
    // spacer 恒位契约：spacerBottom 紧跟末块（零移动的等价终态）
    const lastBlock = container.querySelector<HTMLElement>(
      `.${READING_CLASS_NAMES.block}[data-vsidian-src-start="${blocks[last]!.start}"]`,
    )
    expect(spacerBottomEl.previousSibling).toBe(lastBlock)
  }

  it('仅尾部追加：既有块与 spacerTop 零移动，新块按块序入位（first 钳在 0）', () => {
    const text = makeDoc(100)
    const { container, view, movedInto, blockEls, spacerTop } = setup(text)
    const kept = blockEls() // 块 0..27（首窗）
    const st = spacerTop()
    container.scrollTop = 500 // 窗口 [0,1500)：块 0..41，尾部追加 28..41
    view.updateNow()
    expect(movedInto([...kept, st])).toBe(0)
    expectLayout(container, text, 0, 41)
    view.dispose()
  })

  it('平移（头部回收 + 尾部追加同帧）：保留中段块零移动', () => {
    const text = makeDoc(100)
    const { container, view, movedInto, resetMoves, blockEls } = setup(text)
    container.scrollTop = 2000 // 窗口 [1400,3000)：块 38..83
    view.updateNow()
    const prevAll = blockEls()
    resetMoves() // 只统计目标轮（上一轮新挂块的入位是必要移动）
    container.scrollTop = 2120 // 窗口 [1520,3120)：块 42..86——回收 38..41、挂载 84..86
    view.updateNow()
    const blocks = splitReadingBlocks(text)
    // 保留块 = 上一轮在场且本轮仍在 DOM 的块（42..83）
    const keptStart = Number(blocks[42]!.start)
    const kept = prevAll.filter((el) =>
      container.contains(el) && Number(el.dataset['vsidianSrcStart']) >= keptStart)
    expect(kept.length).toBe(42)
    expect(movedInto(kept)).toBe(0)
    expectLayout(container, text, 42, 86)
    view.dispose()
  })

  it('双向同帧（头部追加 + 尾部回收，视口增高）：保留块零移动，新块入 spacerTop 之后', () => {
    const text = makeDoc(100)
    const { container, view, movedInto, resetMoves, blockEls } = setup(text)
    container.scrollTop = 2000 // 窗口 [1400,3000)：块 38..83（viewport 400）
    view.updateNow()
    const prevAll = blockEls()
    resetMoves() // 只统计目标轮（上一轮新挂块的入位是必要移动）
    stubClientHeight(container, 800)
    container.scrollTop = 1400 // 窗口 [800,2800)：块 22..77——头部 22..37 进、尾部 78..83 出
    view.updateNow()
    const blocks = splitReadingBlocks(text)
    const keptFrom = Number(blocks[38]!.start)
    const keptTo = Number(blocks[77]!.start)
    const kept = prevAll.filter((el) => {
      const s = Number(el.dataset['vsidianSrcStart'])
      return container.contains(el) && s >= keptFrom && s <= keptTo
    })
    expect(kept.length).toBe(40)
    expect(movedInto(kept)).toBe(0)
    expectLayout(container, text, 22, 77)
    view.dispose()
  })

  it('窗口不变：container 零 DOM 写（防 RO 空转契约保持）', () => {
    const text = makeDoc(100)
    const { view, movedInto, blockEls, spacerTop, spacerBottom } = setup(text)
    view.updateNow() // scrollTop 未变 → 窗口不变
    expect(movedInto([...blockEls(), spacerTop(), spacerBottom()])).toBe(0)
    view.dispose()
  })
})

// ---- #419 阅读态标题折叠：折叠状态消费（块过滤 + 标题装饰 + 探针） ----
// Live 与阅读共享同一折叠状态集（#419 翻案 #416 定案 1）：本族用例钉住
// VirtualReadingView 的消费面——setFoldState 过滤隐藏区块、折叠标题装饰
// （箭头/省略号/类名/可访问属性）、onToggle 回调、rebuild:false 协作形态、
// 锚点 floor 语义与探针结构性字段。绘制层断言归浏览器套件 headingFoldReading。
import { EditorState } from '@codemirror/state'
import {
  collectHeadings,
  foldableHeadingSpans,
  type HeadingFoldSpan,
} from '../../src/webview/headingFold'

describe('阅读态标题折叠（#419）：折叠状态消费', () => {
  const DOC = '# T1\nalpha body\n\n## T2\nbeta body\n\n# T3\ntail body\n'

  /** 与生产 syncController 同源派生：可折叠全集（foldableSpansCached 形态） */
  function foldables(): HeadingFoldSpan[] {
    const state = EditorState.create({ doc: DOC })
    return foldableHeadingSpans(collectHeadings(state.doc), state.doc)
  }

  function setupFold(onFoldToggle?: (key: number) => void) {
    const container = createReadingContainer()
    // 生产 syncController 恒注入回调；省略时默认空回调（无回调形态由
    // 「无折叠数据零装饰」负向断言钉住）
    const view = new VirtualReadingView(container, { onFoldToggle: onFoldToggle ?? (() => {}) })
    view.setDocument(DOC)
    return { container, view }
  }

  it('折叠后隐藏区块不渲染、标题块保持可见；展开恢复（块序列过滤）', () => {
    const { container, view } = setupFold()
    const spans = foldables()
    const t2 = spans.find((s) => s.key === DOC.indexOf('## T2'))!
    view.setFoldState(spans, new Set([t2.key]))
    expect(container.textContent ?? '').not.toContain('beta body') // T2 节隐藏
    expect(container.textContent ?? '').toContain('T2') // 标题块可见（渲染后无 # 井号）
    expect(container.textContent ?? '').toContain('alpha body') // 区外保持
    expect(container.textContent ?? '').toContain('tail body') // T3 区外保持
    // 展开：隐藏块回到可见序列
    view.setFoldState(spans, new Set())
    expect(container.textContent ?? '').toContain('beta body')
    view.dispose()
  })

  it('折叠标题装饰：foldTarget/foldCollapsed 类 + 箭头与省略号按钮（可访问属性同工厂）', () => {
    const { container, view } = setupFold()
    const spans = foldables()
    const t2 = spans.find((s) => s.key === DOC.indexOf('## T2'))!
    view.setFoldState(spans, new Set([t2.key]))
    // 取 T2 所属标题块（文档序首个 foldTarget 属 T1，未折叠）
    const headingEl = [...container.querySelectorAll<HTMLElement>('.vsidian-reading-fold-target')]
      .find((el) => el.getAttribute('data-vsidian-src-start') === String(t2.key))!
    expect(headingEl.classList.contains('vsidian-reading-fold-collapsed')).toBe(true)
    const arrow = headingEl.querySelector<HTMLElement>('.vsidian-reading-fold-arrow')!
    expect(arrow.getAttribute('aria-expanded')).toBe('false') // 折叠中
    expect(arrow.querySelector('svg')).not.toBeNull()
    const ellipsis = headingEl.querySelector<HTMLElement>('.vsidian-reading-fold-ellipsis')!
    expect(ellipsis.textContent).toContain('⋯')
    expect(ellipsis.getAttribute('aria-label')).toBeTruthy()
    // 未折叠标题：有箭头无折叠类、无省略号
    view.setFoldState(spans, new Set())
    expect(container.querySelector('.vsidian-reading-fold-collapsed')).toBeNull()
    expect(container.querySelector('.vsidian-reading-fold-ellipsis')).toBeNull()
    expect(container.querySelector('.vsidian-reading-fold-arrow')).not.toBeNull()
    view.dispose()
  })

  it('不可折叠标题（空节）无箭头；无折叠数据零装饰零过滤', () => {
    const { container, view } = setupFold()
    // 空节文档：'# A\n# B\n' 两标题相邻，均不可折叠
    view.setDocument('# A\n# B\nx\n')
    const spans = (() => {
      const state = EditorState.create({ doc: '# A\n# B\nx\n' })
      return foldableHeadingSpans(collectHeadings(state.doc), state.doc)
    })()
    expect(spans.length).toBe(1) // 仅 B 可折叠（A 节含 B 标题非空白）
    view.setFoldState(spans, new Set())
    expect(container.querySelectorAll('.vsidian-reading-fold-arrow').length).toBe(1)
    // 未传入折叠数据（构造后未 setFoldState 的既有行为）：零装饰
    const view2 = new VirtualReadingView(createReadingContainer())
    view2.setDocument(DOC)
    expect(view2['container'].querySelectorAll('.vsidian-reading-fold-arrow').length).toBe(0)
    view2.dispose()
    view.dispose()
  })

  it('onFoldToggle 回调：箭头与省略号点击翻转键（Live StateField 单一事实源闭环入口）', () => {
    const toggled: number[] = []
    const { container, view } = setupFold((key) => toggled.push(key))
    const spans = foldables()
    const t2 = spans.find((s) => s.key === DOC.indexOf('## T2'))!
    view.setFoldState(spans, new Set([t2.key]))
    const ellipsis = container.querySelector<HTMLElement>('.vsidian-reading-fold-ellipsis')!
    ellipsis.click()
    view.setFoldState(spans, new Set()) // 模拟控制器回环后的展开态
    // 取 T2 所属标题块的箭头（文档序首个箭头属 T1）
    const arrow = [...container.querySelectorAll<HTMLElement>('.vsidian-reading-fold-arrow')]
      .find((el) => el.closest('[data-vsidian-src-start]')?.getAttribute('data-vsidian-src-start') === String(t2.key))!
    arrow.click()
    expect(toggled).toEqual([t2.key, t2.key])
    view.dispose()
  })

  it('折叠切换不重新解析（parseCount 不变）且状态未变时零重建短路', () => {
    const { container, view } = setupFold()
    const spans = foldables()
    const t2 = spans.find((s) => s.key === DOC.indexOf('## T2'))!
    const before = view.getStats().parseCount
    view.setFoldState(spans, new Set([t2.key]))
    view.setFoldState(spans, new Set()) // 展开
    expect(view.getStats().parseCount).toBe(before)
    // 同状态重复同步：容器内容保持（元素不重建）
    const el = container.querySelector('.vsidian-reading-block')
    view.setFoldState(spans, new Set())
    expect(container.querySelector('.vsidian-reading-block')).toBe(el)
    view.dispose()
  })

  it('anchorStartFor 落隐藏区 floor 到折叠标题（切回 Live 的锚点映射）', () => {
    const { view } = setupFold()
    const spans = foldables()
    const t2 = spans.find((s) => s.key === DOC.indexOf('## T2'))!
    view.setFoldState(spans, new Set([t2.key]))
    const betaPos = DOC.indexOf('beta body')
    expect(view.anchorStartFor(betaPos)).toBe(t2.key)
    view.dispose()
  })

  it('collectFoldPaint 探针：结构性字段（计数/文字/隐藏文本采样）', () => {
    const { view } = setupFold()
    const spans = foldables()
    const t2 = spans.find((s) => s.key === DOC.indexOf('## T2'))!
    view.setFoldState(spans, new Set()) // 先同步状态（生产链恒有；探针消费状态集）
    const noFold = view.collectFoldPaint()
    expect(noFold.foldCount).toBe(0)
    expect(noFold.foldableArrowCount).toBe(spans.length)
    expect(noFold.hiddenTextInDom).toBeNull()
    view.setFoldState(spans, new Set([t2.key]))
    const probe = view.collectFoldPaint()
    expect(probe.foldCount).toBe(1)
    expect(probe.foldableArrowCount).toBe(spans.length)
    expect(probe.ellipsisText).toContain('⋯')
    expect(probe.arrowCollapsed).toBe(true)
    expect(probe.hiddenTextInDom).toBe(false) // 隐藏文本不在容器 DOM（结构性）
    // jsdom 无布局：visible 类字段恒 false，绘制层断言归浏览器套件
    expect(probe.ellipsisVisible).toBe(false)
    expect(probe.arrowVisible).toBe(false)
    view.dispose()
  })

  it('折叠态下文档增量重建（refreshReading 顺序：先新折叠态再 setDocument）过滤与键映射一致', () => {
    const { container, view } = setupFold()
    const spans = foldables()
    const t2 = spans.find((s) => s.key === DOC.indexOf('## T2'))!
    view.setFoldState(spans, new Set([t2.key]))
    expect(container.textContent ?? '').not.toContain('beta body')
    // 外部增量：文档前插一行（折叠键随 ChangeSet 平移 = 标题行行首平移）
    const inserted = 'pre line\n'
    const doc2 = inserted + DOC
    const spans2 = (() => {
      const state = EditorState.create({ doc: doc2 })
      return foldableHeadingSpans(collectHeadings(state.doc), state.doc)
    })()
    const key2 = doc2.indexOf('## T2')
    expect(key2).toBe(t2.key + inserted.length) // 键映射语义 = 行首 offset 平移
    // refreshReading 真实顺序（syncReadingFolds(false) → setDocument）：
    // 组合重建后仍只隐藏平移后的 T2 节，区外与前置行保持
    view.setFoldState(spans2, new Set([key2]), { rebuild: false })
    view.setDocument(doc2)
    const text = container.textContent ?? ''
    expect(text).toContain('pre line')
    expect(text).not.toContain('beta body')
    expect(text).toContain('alpha body')
    expect(text).toContain('tail body')
    // 反例钉住映射语义：未映射的旧键在新文档上脱靶（有效折叠为空，
    // 不隐藏任何节——键集与可折叠全集的交集派生）
    view.setFoldState(spans2, new Set([t2.key]), { rebuild: false })
    view.setDocument(doc2)
    expect(container.textContent ?? '').toContain('beta body')
    view.dispose()
  })
})

// ---- #655/T04 阅读态 callout 折叠装饰：按源锚点配对容器（评审修复 P2） ----
// 块内 div.callout 与可折叠 span 的配对必须按键位（span.key = 标题行行首
// 偏移 = 渲染期 data-vsidian-src-start 锚点）精确匹配：不可折叠 callout
// （无符号/标题-only）同样渲染容器但不产出折叠记录，按序 zip 会把它们
// 错配进可折叠序列——箭头与 is-collapsible/is-collapsed 挂到错误容器。
import { collectCalloutFolds, calloutFoldView, type CalloutFoldSpan } from '../../src/webview/calloutFold'

describe('阅读态 callout 折叠装饰（#655/T04）：键位配对容器', () => {
  /** 组装：阅读视图 + 默认折叠视图注入（与生产 syncReadingCalloutFolds 同源派生形态） */
  function setupCalloutFold(doc: string): {
    container: HTMLElement
    view: VirtualReadingView
    spans: CalloutFoldSpan[]
    toggled: number[]
  } {
    const root = document.createElement('div')
    root.id = 'app'
    const container = createReadingContainer()
    root.append(container)
    document.body.append(root)
    const toggled: number[] = []
    const view = new VirtualReadingView(container, {
      onCalloutFoldToggle: (key) => toggled.push(key),
    })
    view.setDocument(doc)
    const spans = collectCalloutFolds(EditorState.create({ doc }).doc)
    view.setCalloutFoldState(calloutFoldView(new Map(), spans))
    return { container, view, spans, toggled }
  }

  it('无符号外层嵌 + 内层：内层箭头挂内层容器，无符号外层零折叠装饰', () => {
    const doc = [
      '> [!note] 无符号外层标题', // 1
      '> 外层正文行', // 2
      '> > [!tip]+ 可折叠内层标题', // 3
      '> > 内层正文行', // 4
    ].join('\n')
    const { container, view, spans, toggled } = setupCalloutFold(doc)
    try {
      expect(spans).toHaveLength(1) // 仅内层可折叠（外层无符号）
      const outer = container.querySelector<HTMLElement>('div.callout[data-callout="note"]')
      const inner = container.querySelector<HTMLElement>('div.callout[data-callout="tip"]')
      expect(outer).not.toBeNull()
      expect(inner).not.toBeNull()
      // 无符号外层：自身标题无箭头、无 is-collapsible（不可折叠容器零
      // 装饰；:scope 限定自身标题——嵌套内层不在判定面）
      expect(outer!.querySelector(':scope > .callout-title .callout-fold')).toBeNull()
      expect(outer!.classList.contains('is-collapsible')).toBe(false)
      // 可折叠内层：is-collapsible + 标题尾箭头挂内层容器自身
      expect(inner!.classList.contains('is-collapsible')).toBe(true)
      const arrow = inner!.querySelector<HTMLElement>(':scope > .callout-title .callout-fold')
      expect(arrow).not.toBeNull()
      arrow!.dispatchEvent(new MouseEvent('click', { bubbles: true }))
      expect(toggled).toEqual([spans[0]!.key])
    } finally {
      view.dispose()
      container.remove()
    }
  })

  it('同块混排（列表内）：无符号在前、有符号在后——箭头挂有符号容器', () => {
    const doc = [
      '- > [!warning] 无符号项', // 1
      '  > 无符号正文', // 2
      '- > [!example]+ 可折叠项', // 3
      '  > 可折叠正文', // 4
    ].join('\n')
    const { container, view, spans } = setupCalloutFold(doc)
    try {
      expect(spans).toHaveLength(1)
      const noFold = container.querySelector<HTMLElement>('div.callout[data-callout="warning"]')
      const foldable = container.querySelector<HTMLElement>('div.callout[data-callout="example"]')
      expect(noFold).not.toBeNull()
      expect(foldable).not.toBeNull()
      expect(noFold!.querySelector('.callout-fold')).toBeNull()
      expect(noFold!.classList.contains('is-collapsible')).toBe(false)
      expect(foldable!.querySelector('.callout-fold')).not.toBeNull()
      expect(foldable!.classList.contains('is-collapsible')).toBe(true)
    } finally {
      view.dispose()
      container.remove()
    }
  })

  it('同一块内多个可折叠 callout：各自容器各自配对（文档序回归）', () => {
    const doc = [
      '- > [!example]+ 甲项', // 1
      '  > 甲正文', // 2
      '- > [!tip]- 乙项', // 3
      '  > 乙正文', // 4
    ].join('\n')
    const { container, view, spans } = setupCalloutFold(doc)
    try {
      expect(spans).toHaveLength(2)
      const jia = container.querySelector<HTMLElement>('div.callout[data-callout="example"]')
      const yi = container.querySelector<HTMLElement>('div.callout[data-callout="tip"]')
      expect(jia).not.toBeNull()
      expect(yi).not.toBeNull()
      const jiaArrow = jia!.querySelector<HTMLElement>('.callout-fold')
      const yiArrow = yi!.querySelector<HTMLElement>('.callout-fold')
      expect(jiaArrow).not.toBeNull()
      expect(yiArrow).not.toBeNull()
      expect(jiaArrow!.dataset['calloutFold']).toBe('+')
      expect(yiArrow!.dataset['calloutFold']).toBe('-')
      // 乙项默认收起（tip-）：is-collapsed 挂乙容器、甲容器不挂
      expect(yi!.classList.contains('is-collapsed')).toBe(true)
      expect(jia!.classList.contains('is-collapsed')).toBe(false)
    } finally {
      view.dispose()
      container.remove()
    }
  })

  it('无折叠数据零装饰（无回调/空集形态维持）', () => {
    const doc = '> [!note]+ 标题\n> 正文\n'
    const container = createReadingContainer()
    document.body.append(container)
    const view = new VirtualReadingView(container)
    try {
      view.setDocument(doc)
      view.setCalloutFoldState(calloutFoldView(new Map(), collectCalloutFolds(EditorState.create({ doc }).doc)))
      // 无 onCalloutFoldToggle 回调：不注入箭头（容器仍照常渲染）
      expect(container.querySelector('.callout-fold')).toBeNull()
      expect(container.querySelector('div.callout')).not.toBeNull()
    } finally {
      view.dispose()
      container.remove()
    }
  })
})
