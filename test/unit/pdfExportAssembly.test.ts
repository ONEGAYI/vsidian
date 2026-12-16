// @vitest-environment jsdom
// T02（#622）PDF 导出页正文装配单元测试（jsdom 控制器先例）：嵌入展开
// （一层边界/循环断链）、失败降级形态、媒体/PDF/iframe 静态说明与真实
// 链接、完成信号谓词分层（图片/图形——固定延迟证伪的信号面）。
import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { installLocale } from '../../src/shared/i18n'
import { en } from '../../src/shared/locales/en'
import { zhCn } from '../../src/shared/locales/zh-cn'
import {
  evaluateExportReadiness,
  fileLinkOf,
  mediaNoticeTargetOf,
  mountExportDocument,
  PDF_EXPORT_CLASS_NAMES,
  PDF_EXPORT_HEADING_DOC_ATTR,
  resolveDocRelativePath,
  type PdfExportAssemblyHandle,
} from '../../src/webview/pdfExportAssembly'
import { MERMAID_CODE_ATTR, MERMAID_STATE_ATTR, GRAPHIC_LANG_ATTR } from '../../src/shared/mermaid'
import type { PdfExportPagePayload } from '../../src/shared/pdfExportPayload'
import { IMAGE_SIZE_PCT_ATTR } from '../../src/webview/imageResource'

beforeAll(() => {
  installLocale('zh-cn', zhCn)
})

interface ImageProbe {
  src: string
  sourceFsPath: string | undefined
}

function payloadOf(overrides: Partial<PdfExportPagePayload> = {}): PdfExportPagePayload {
  return {
    docs: [{
      fsPath: 'D:/vault/笔记甲.md',
      docName: '笔记甲.md',
      text: [
        '# 首段标题',
        '',
        '起始段文本。',
        '',
        '![[嵌入乙]]',
        '',
        '![[missing-note]]',
        '',
        '![[视频丙.mp4]]',
        '',
        '![[文档丁.pdf]]',
        '',
        '中段：![本地图](local.png) 与 ![缺失图](gone.png)。',
        '',
        '```mermaid',
        'graph TD; A-->B;',
        '```',
        '',
        '尾段文本 PDF-ASSEMBLY-TAIL。',
      ].join('\n'),
      version: 3,
    }],
    embeds: [{
      inner: '嵌入乙',
      fsPath: 'D:/vault/嵌入乙.md',
      docName: '嵌入乙.md',
      text: '## 乙标题\n\n乙正文（未保存版本固定）。\n\n![[笔记甲]]',
      version: 9,
    }],
    mediaEmbeds: [
      { inner: '视频丙.mp4', kind: 'media', fsPath: 'D:/vault/视频丙.mp4' },
      { inner: '文档丁.pdf', kind: 'pdf', fsPath: 'D:/vault/文档丁.pdf' },
    ],
    embedFailures: [{ inner: 'missing-note', reason: 'not-found' }],
    style: { dark: false, vars: {}, reading: {} },
    snippets: [],
    breaks: false,
    mermaidUri: '',
    resBase: '',
    locale: 'zh-cn',
    ...overrides,
  }
}

function setup(overrides: Partial<PdfExportPagePayload> = {}): {
  handle: PdfExportAssemblyHandle
  root: HTMLElement
  images: ImageProbe[]
} {
  const root = document.createElement('div')
  document.body.appendChild(root)
  const images: ImageProbe[] = []
  const handle = mountExportDocument(root, payloadOf(overrides), {
    images: {
      resolve: async (src, sourceFsPath) => {
        images.push({ src, sourceFsPath })
        if (src.includes('gone')) {
          return { ok: false, reason: 'not-found' }
        }
        return { ok: true, url: `mock://${src}` }
      },
    },
    channel: {
      send: async (message) => ({ reqId: message.reqId, ok: false, reason: 'blocked' }),
    },
  })
  return { handle, root, images }
}

/** jsdom 不做真实图片装载：对 loading 槽位补装载终态（complete/
 *  naturalWidth 以属性定义模拟浏览器已装载态）并派发 load 事件 */
async function settleImages(root: HTMLElement): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 20))
  for (const img of Array.from(root.querySelectorAll<HTMLImageElement>('img[data-vsidian-img-state="loading"]'))) {
    Object.defineProperty(img, 'naturalWidth', { configurable: true, get: () => 640 })
    Object.defineProperty(img, 'complete', { configurable: true, get: () => true })
    img.dispatchEvent(new Event('load'))
  }
}

afterEach(() => {
  document.body.textContent = ''
})

describe('#808 受控图形只在对应围栏上装配，解码落定才可打印', () => {
  it('选区用原始 LF 位置；长围栏不切碎，坏图恢复源码，不把 SVG 当 HTML', () => {
    const text = ['~~~chart', ...Array(80).fill('<script>x</script>'), '~~~'].join('\n')
    const doc = { ...payloadOf().docs[0], text: 'abc\n' + text }
    const { root, handle, images } = setup({
      docs: [doc], fragments: [{ start: 4, end: doc.text.length, text }],
      graphics: [{ from: 4, section: 0, item: 'a.md:2', format: 'svg', data: 'YmFk' }],
    })
    expect(handle.readiness().graphics).toBe(false)
    const img = root.querySelector('img')!
    expect(img.src).toBe('data:image/svg+xml;base64,YmFk')
    expect(images).toHaveLength(0)
    img.dispatchEvent(new Event('error'))
    expect(evaluateExportReadiness(handle)).toMatchObject({
      asyncReady: true, failures: [{ kind: 'graphic', item: 'a.md:2', reason: 'load-failed' }],
    })
    expect(root.querySelector('script, img')).toBeNull()
    expect(root.textContent).toContain('<script>x</script>')
    expect(root.querySelectorAll('pre')).toHaveLength(1)
  })

  it('同文重复嵌入按出现隔离，拒绝只回退该位置，未接管仍用原始代码', () => {
    const doc = { ...payloadOf().docs[0], text: '~~~chart\nsource\n~~~' }
    const { root, handle } = setup({
      docs: [{ ...doc, text: '![[b]]\n\n![[b]]\n\n' + doc.text }],
      embeds: [{ ...doc, inner: 'b', fsPath: '/vault/b.md' }],
      graphics: [
        { from: 0, section: 0, embed: { inner: 'b', occurrence: 0 }, item: 'b.md:1', format: 'png', data: 'YWJj' },
        { from: 0, section: 0, embed: { inner: 'b', occurrence: 1 }, item: 'b.md:1', failure: 'denied.' },
      ],
    })
    const img = root.querySelector('img')!
    expect(img.src).toBe('data:image/png;base64,YWJj')
    Object.defineProperty(img, 'naturalWidth', { value: 8 })
    img.dispatchEvent(new Event('load'))
    expect(evaluateExportReadiness(handle)).toMatchObject({
      asyncReady: true, failures: [{ kind: 'graphic', item: 'b.md:1 — denied', reason: 'source-preserved' }],
    })
    expect(root.querySelectorAll('pre code')).toHaveLength(2)
    expect(root.querySelectorAll('img')).toHaveLength(1)
  })
})

describe('mountExportDocument：全量装配与嵌入展开', () => {
  it('主文档全量块装配（标题/段落/嵌入/代码块不依赖视口）', () => {
    const { root } = setup()
    expect(root.querySelectorAll('.vsidian-reading-block').length).toBeGreaterThan(5)
    expect(root.textContent).toContain('首段标题')
    expect(root.textContent).toContain('尾段文本 PDF-ASSEMBLY-TAIL。')
  })

  it('T08 callout 强制展开：`-` 与多层嵌套正文在导出 DOM 完整可见（不产折叠态/箭头）', () => {
    const { root } = setup({
      docs: [{
        fsPath: 'D:/vault/笔记甲.md',
        docName: '笔记甲.md',
        text: [
          '# 导出篇',
          '',
          '> [!note]- 外层收起声明',
          '> 外层正文 T08-OUTER-BODY。',
          '',
          '> > [!warning]- 中层收起声明',
          '> > 中层正文 T08-MIDDLE-BODY。',
          '> >',
          '> > > [!bug]- 内层收起声明',
          '> > > 内层正文 T08-INNER-BODY。',
          '',
          '尾段。',
        ].join('\n'),
        version: 5,
      }],
    })
    // 全部三层正文在导出 DOM 中真实可读（.callout-content 文本在场）
    expect(root.textContent).toContain('T08-OUTER-BODY')
    expect(root.textContent).toContain('T08-MIDDLE-BODY')
    expect(root.textContent).toContain('T08-INNER-BODY')
    // 强制展开的形态契约：无折叠状态类、无折叠箭头（装配层不消费任何面板折叠态）
    expect(root.querySelectorAll('.callout.is-collapsed')).toHaveLength(0)
    expect(root.querySelectorAll('.callout-fold')).toHaveLength(0)
    // callout 家族结构完整（含嵌套容器的 data-callout）
    const types = Array.from(root.querySelectorAll<HTMLElement>('div.callout')).map((el) => el.dataset['callout'])
    expect(types).toEqual(['note', 'warning', 'bug'])
    // 图标位在场（默认 mask 通道——PDF 页样式快照提供类型表变量）
    expect(root.querySelectorAll('.callout .callout-icon')).toHaveLength(3)
  })

  it('T08 嵌入目标 B 的 callout 同样强制展开（docScope 隔离下完整可读）', () => {
    const { root } = setup({
      embeds: [{
        inner: '嵌入乙',
        fsPath: 'D:/vault/嵌入乙.md',
        docName: '嵌入乙.md',
        text: ['> [!tip]- 嵌入内收起声明', '嵌入内正文 T08-EMBED-BODY。'].join('\n'),
        version: 10,
      }],
    })
    expect(root.textContent).toContain('T08-EMBED-BODY')
    expect(root.querySelectorAll('.callout.is-collapsed')).toHaveLength(0)
    expect(root.querySelectorAll('.callout-fold')).toHaveLength(0)
  })

  it('T08 callout 图标注入接线：装配消费 --callout-icon 计算值（片段定制进 PDF）', () => {
    const root = document.createElement('div')
    document.body.appendChild(root)
    // 片段定制等价最小形态：值先于装配在导出根就位（真实场景为 PDF 页样式快照）
    root.style.setProperty('--callout-icon', '"lucide-flame"')
    mountExportDocument(root, payloadOf({
      docs: [{
        fsPath: 'D:/vault/笔记甲.md',
        docName: '笔记甲.md',
        text: '> [!note]- 标题\n> 正文。',
        version: 6,
      }],
    }), {
      images: { resolve: async () => ({ ok: false, reason: 'unused' }) },
      channel: { send: async (message) => ({ reqId: message.reqId, ok: false, reason: 'blocked' }) },
    })
    const icon = root.querySelector<HTMLElement>('.callout .callout-icon')!
    expect(icon.classList.contains('vsidian-callout-icon-custom')).toBe(true)
    expect(icon.innerHTML).toContain('<svg')
  })

  it('#867 PDF 仅安装校验通过的 Callout 快照，卸载不留样式', () => {
    const row = { addonId: 'a', id: 'review', aliases: ['checkup'], color: '#df389e', icon: 'lucide-check' }
    const render = (color: string) => setup({
      docs: [{ fsPath: '/A.md', docName: 'A.md', text: '> [!checkup]- 标题\n> 正文', version: 1 }],
      style: { dark: false, vars: {}, reading: {}, callouts: {
        version: 1, selected: { review: 'a' }, sources: [{ ...row, color }],
      } },
    })
    const baseline = document.head.querySelectorAll('style').length
    const { root, handle } = render(row.color)
    expect(getComputedStyle(root.querySelector('[data-callout="checkup"]')!).getPropertyValue('--callout-color')).toBe(row.color)
    handle.dispose()
    expect(document.head.querySelectorAll('style')).toHaveLength(baseline)
    const bad = render('#fff;}body{color:red')
    expect(document.head.querySelectorAll('style')).toHaveLength(baseline)
    bad.handle.dispose()
  })

  it('T05 标题书签埋点：heading 块挂 level 标记且 DOM 序即文档序', () => {
    const { root } = setup({
      docs: [{
        fsPath: 'D:/vault/笔记甲.md',
        docName: '笔记甲.md',
        text: [
          '# 顶层标题',
          '',
          '### 三级小节',
          '',
          '## 二级小节',
          '',
          '正文段。',
        ].join('\n'),
        version: 4,
      }],
    })
    const marks = Array.from(root.querySelectorAll<HTMLElement>('[data-vsidian-heading-level]'))
    expect(marks.map((el) => el.getAttribute('data-vsidian-heading-level'))).toEqual(['1', '3', '2'])
    // 文档序 = querySelectorAll 序（宿主 readHeadingMarks 的书签顺序依据）；
    // 标题文本取 textContent（行内标记天然剥离；宿主拉取时 trim——断言同口径）
    expect(marks.map((el) => (el.textContent ?? '').trim())).toEqual(['顶层标题', '三级小节', '二级小节'])
    // 非标题块不挂标记
    expect(root.querySelector('p[data-vsidian-heading-level]')).toBeNull()
  })

  it('T05 埋点覆盖嵌入展开目标：B 的标题块同样携带 level 标记', () => {
    const { root } = setup()
    const embedBox = root.querySelector('.vsidian-pdf-embed-expanded')
    expect(embedBox).not.toBeNull()
    expect(embedBox!.querySelectorAll('[data-vsidian-heading-level]').length).toBeGreaterThan(0)
  })

  it('嵌入目标展开：B 全文进场、来源标识行在场、B 的 docScope 标记', () => {
    const { root } = setup()
    const expanded = root.querySelector(`.${PDF_EXPORT_CLASS_NAMES.embedExpanded}`)
    expect(expanded).not.toBeNull()
    expect(expanded!.textContent).toContain('乙标题')
    expect(expanded!.textContent).toContain('乙正文（未保存版本固定）。')
    expect(expanded!.querySelector(`.${PDF_EXPORT_CLASS_NAMES.embedSourceLabel}`)?.textContent).toBe('嵌入乙.md')
    expect(expanded!.getAttribute('data-vsidian-doc-scope')).toBeTruthy()
  })

  it('一层展开边界：B 内嵌块保留占位引用行（A→B→A 循环断链）', () => {
    const { root } = setup()
    const expanded = root.querySelector(`.${PDF_EXPORT_CLASS_NAMES.embedExpanded}`)!
    // B 内 ![[笔记甲]] 不再展开（无嵌套 expanded 容器），保留占位引用文本
    expect(expanded.querySelectorAll(`.${PDF_EXPORT_CLASS_NAMES.embedExpanded}`)).toHaveLength(0)
    expect(expanded.textContent).toContain('![[笔记甲]]')
  })

  it('预取失败嵌入：占位替换为可见失败说明，登记 failure（embed/not-found）', () => {
    const { handle, root } = setup()
    expect(root.textContent).toContain('missing-note')
    expect(handle.failures).toEqual([{ kind: 'embed', item: 'missing-note', reason: 'not-found' }])
  })

  it('媒体/PDF 嵌入：静态说明 + 真实链接（本地 file:///，不伪装）', () => {
    const { root } = setup()
    const links = Array.from(root.querySelectorAll<HTMLAnchorElement>(`a.${PDF_EXPORT_CLASS_NAMES.noticeLink}`))
    const hrefs = links.map((a) => a.getAttribute('href') ?? '')
    expect(hrefs).toContain(fileLinkOf('D:/vault/视频丙.mp4'))
    expect(hrefs).toContain(fileLinkOf('D:/vault/文档丁.pdf'))
    expect(hrefs.some((href) => href.startsWith('file:///D:/vault/'))).toBe(true)
  })

  it('正文 video/audio/iframe 元素降级为说明+链接（远端原 URL 不伪装本机路径）', () => {
    const payload = payloadOf()
    payload.docs[0]!.text = '<video src="https://example.com/v.mp4"></video>\n\n<iframe src="https://example.com/page"></iframe>'
    const root = document.createElement('div')
    document.body.appendChild(root)
    mountExportDocument(root, payload, {
      images: { resolve: async () => ({ ok: false, reason: 'blocked' }) },
      channel: { send: async (m) => ({ reqId: m.reqId, ok: false, reason: 'blocked' }) },
    })
    expect(root.querySelector('video')).toBeNull()
    expect(root.querySelector('iframe')).toBeNull()
    const links = Array.from(root.querySelectorAll<HTMLAnchorElement>(`a.${PDF_EXPORT_CLASS_NAMES.noticeLink}`))
    expect(links.map((a) => a.href)).toEqual(['https://example.com/v.mp4', 'https://example.com/page'])
  })
})

describe('mountExportDocument：完成信号分层', () => {
  it('图片解析请求以来源身份发起（主文档 A 身份）', async () => {
    const { images } = setup()
    await Promise.resolve()
    expect(images.some((probe) => probe.src.includes('local.png') && probe.sourceFsPath === 'D:/vault/笔记甲.md')).toBe(true)
  })

  it('嵌入目标内的图片按嵌入文档身份解析一次（不被主文档根剥成空 src）', async () => {
    const payload = payloadOf()
    payload.docs[0]!.text = '![[嵌入乙]]\n\n主图：![主图](local.png)。'
    payload.embeds[0]!.text = '## 乙标题\n\n![乙图](目标图.png)\n\n乙尾。'
    const { root, images } = setup(payload)
    await settleImages(root)
    // 嵌入文档身份的图片请求：src 完整、来源 = 嵌入文档
    expect(images).toContainEqual({ src: '目标图.png', sourceFsPath: 'D:/vault/嵌入乙.md' })
    // 不得向宿主发空图源（那会被分类成 blocked 并覆盖成错误态）
    expect(images.filter((probe) => probe.src === '')).toEqual([])
    // 嵌入内的图片槽位不是错误态
    const embedBox = root.querySelector(`.${PDF_EXPORT_CLASS_NAMES.embedExpanded}`)!
    const embedImg = embedBox.querySelector<HTMLImageElement>('img')
    expect(embedImg).not.toBeNull()
    expect(embedImg!.dataset['vsidianImgState']).toBe('loaded')
    expect(embedImg!.dataset['vsidianImgSrc']).toBe('目标图.png')
  })

  it('失败图片终态登记 failure（image/not-found）且不阻塞就绪', async () => {
    const { handle, root } = setup()
    await settleImages(root)
    const readiness = evaluateExportReadiness(handle)
    expect(readiness.images).toBe(true)
    expect(readiness.failures).toContainEqual({ kind: 'image', item: 'gone.png', reason: 'not-found' })
    expect(readiness.asyncReady).toBe(true)
  })

  it('图形容器非终态（pending/rendering）时 graphics=false——信号谓词而非固定延迟', async () => {
    const { handle, root } = setup()
    await settleImages(root)
    // 注入一个 pending 容器（模拟慢渲染中的真实形态）
    const pending = document.createElement('div')
    pending.setAttribute(GRAPHIC_LANG_ATTR, 'mermaid')
    pending.setAttribute(MERMAID_CODE_ATTR, 'graph TD')
    pending.setAttribute(MERMAID_STATE_ATTR, 'pending')
    root.querySelector('.vsidian-view-reading')!.appendChild(pending)
    let readiness = evaluateExportReadiness(handle)
    expect(readiness.graphics).toBe(false)
    expect(readiness.asyncReady).toBe(false)
    pending.setAttribute(MERMAID_STATE_ATTR, 'rendered')
    readiness = evaluateExportReadiness(handle)
    expect(readiness.graphics).toBe(true)
    expect(readiness.asyncReady).toBe(true)
  })

  it('图片槽位未终态（loading）时 images=false', async () => {
    const { handle, root } = setup()
    await new Promise((resolve) => setTimeout(resolve, 20))
    const img = document.createElement('img')
    img.setAttribute('data-vsidian-img-state', 'loading')
    root.querySelector('.vsidian-view-reading')!.appendChild(img)
    const readiness = evaluateExportReadiness(handle)
    expect(readiness.images).toBe(false)
  })
})

describe('mountExportDocument：T03（#623）选区片段装配', () => {
  /** 选区导出样例：标题 + 表格 + 列表（两组）+ 围栏 + 图片段 + 尾段。
   *  片段切片只取选中字符（与 pdfExportSelection 单测同一「不扩大」口径）。 */
  const SELECTION_DOC = [
    '# T03 选区样例标题',
    '',
    '| 列甲 | 列乙 |',
    '| --- | --- |',
    '| 值一 | 值二 |',
    '',
    '- 列表组一根',
    '',
    '- 列表组二根',
    '',
    '```js',
    'const half = 1',
    'const outside = 2',
    '```',
    '',
    '中段：![选区图](sel.png)。',
    '',
    '选区外尾段：T03-OUTSIDE-TAIL。',
  ].join('\n')

  function selectionPayload(fragments: Array<{ start: number; end: number; text: string }>): PdfExportPagePayload {
    return payloadOf({
      docs: [{
        fsPath: 'D:/vault/笔记甲.md',
        docName: '笔记甲.md',
        text: SELECTION_DOC,
        version: 7,
      }],
      embeds: [],
      mediaEmbeds: [],
      embedFailures: [],
      fragments,
    })
  }

  function slice(text: string, start: number, end: number): { start: number; end: number; text: string } {
    return { start, end, text: text.slice(start, end) }
  }

  function mountFragments(payload: PdfExportPagePayload, images: ImageProbe[] = []): HTMLElement {
    const root = document.createElement('div')
    document.body.appendChild(root)
    mountExportDocument(root, payload, {
      images: {
        resolve: async (src, sourceFsPath) => {
          images.push({ src, sourceFsPath })
          return { ok: true, url: `mock://${src}` }
        },
      },
      channel: { send: async (m) => ({ reqId: m.reqId, ok: false, reason: 'blocked' }) },
    })
    return root
  }

  it('片段在场时全文不挂载：选区外文字（标题/闭合围栏/尾段）不进入正文', () => {
    const head = SELECTION_DOC.indexOf('| 值一')
    const root = mountFragments(selectionPayload([slice(SELECTION_DOC, head, head + 4)]))
    expect(root.textContent).toContain('值一')
    expect(root.textContent).not.toContain('选区样例标题')
    expect(root.textContent).not.toContain('outside')
    expect(root.textContent).not.toContain('T03-OUTSIDE-TAIL')
  })

  it('半表格行：只输出实际选中文字（不扩成完整表格网格）', () => {
    const rowStart = SELECTION_DOC.indexOf('| 值一 | 值二 |')
    // 行中「值一 | 值二」字符区间（含管道）：独立解析后无表头，不构成表格
    const root = mountFragments(selectionPayload([slice(SELECTION_DOC, rowStart + 2, rowStart + 11)]))
    expect(root.querySelector('table')).toBeNull()
    expect(root.textContent).toContain('值一 | 值二')
    expect(root.textContent).not.toContain('列甲')
  })

  it('半围栏：从围栏标记起选中到首行代码结尾——无闭合围栏按开放围栏真实降级', () => {
    const open = SELECTION_DOC.indexOf('```js')
    const inside = SELECTION_DOC.indexOf('const half = 1')
    // 片段 = '```js\nconst half = 1'：独立解析为未闭合围栏（代码块），
    // 不暗中补齐闭合围栏，选区外的第二行代码不进入
    const root = mountFragments(selectionPayload([slice(SELECTION_DOC, open, inside + 'const half = 1'.length)]))
    expect(root.textContent).toContain('const half = 1')
    expect(root.textContent).not.toContain('outside')
    // 未闭合围栏按真实降级呈现为代码块（而非段落或补齐的完整卡片）
    expect(root.querySelectorAll('pre, code').length).toBeGreaterThan(0)
  })

  it('围栏中段切片：标记不在片段内按普通文本呈现（真实降级，不补围栏）', () => {
    const inside = SELECTION_DOC.indexOf('const half = 1')
    // 片段只含代码行本身（无 ``` 标记）：独立解析为普通段落文本
    const root = mountFragments(selectionPayload([slice(SELECTION_DOC, inside, inside + 'const half = 1'.length)]))
    expect(root.textContent).toContain('const half = 1')
    expect(root.querySelectorAll('pre, code').length).toBe(0)
  })

  it('多选区按文档顺序装配，两个列表片段不连结成同一列表', () => {
    const listA = SELECTION_DOC.indexOf('- 列表组一根')
    const listB = SELECTION_DOC.indexOf('- 列表组二根')
    const root = mountFragments(selectionPayload([
      slice(SELECTION_DOC, listA, listA + '- 列表组一根'.length),
      slice(SELECTION_DOC, listB, listB + '- 列表组二根'.length),
    ]))
    const lists = Array.from(root.querySelectorAll('ul'))
    expect(lists).toHaveLength(2)
    // 顺序：组一在组二之前（DOM 顺序 = 文档顺序）
    const orderA = root.textContent!.indexOf('列表组一根')
    const orderB = root.textContent!.indexOf('列表组二根')
    expect(orderA).toBeGreaterThan(-1)
    expect(orderA).toBeLessThan(orderB)
  })

  it('片段间无意外语法连结：表头行片段与数据行片段保持独立（不拼成新表格行）', () => {
    const header = SELECTION_DOC.indexOf('| 列甲 | 列乙 |')
    const row = SELECTION_DOC.indexOf('| 值一 | 值二 |')
    // 表头行片段 + 数据行片段分别独立解析：各自是孤立管道行，不构成表格
    const root = mountFragments(selectionPayload([
      slice(SELECTION_DOC, header, header + '| 列甲 | 列乙 |'.length),
      slice(SELECTION_DOC, row, row + '| 值一 | 值二 |'.length),
    ]))
    expect(root.querySelector('table')).toBeNull()
    expect(root.textContent).toContain('列甲')
    expect(root.textContent).toContain('值一')
  })

  it('片段内相对图片以主文档身份解析（sourceFsPath=原文档 fsPath）', async () => {
    const imgLine = SELECTION_DOC.indexOf('中段：![选区图](sel.png)。')
    const images: ImageProbe[] = []
    mountFragments(selectionPayload([slice(SELECTION_DOC, imgLine, imgLine + '中段：![选区图](sel.png)。'.length)]), images)
    await Promise.resolve()
    expect(images).toContainEqual({ src: 'sel.png', sourceFsPath: 'D:/vault/笔记甲.md' })
  })

  it('片段内块级嵌入仍展开（嵌入消费对片段装配生效，一层边界不变）', () => {
    const text = '前段。\n\n![[嵌入乙]]\n\n后段。'
    const at = text.indexOf('![[嵌入乙]]')
    const payload = payloadOf({
      docs: [{ fsPath: 'D:/vault/笔记甲.md', docName: '笔记甲.md', text, version: 7 }],
      mediaEmbeds: [],
      embedFailures: [],
      fragments: [{ start: at, end: at + '![[嵌入乙]]'.length, text: text.slice(at, at + '![[嵌入乙]]'.length) }],
    })
    const root = mountFragments(payload)
    const expanded = root.querySelector(`.${PDF_EXPORT_CLASS_NAMES.embedExpanded}`)
    expect(expanded).not.toBeNull()
    expect(expanded!.textContent).toContain('乙正文')
    expect(root.textContent).not.toContain('前段')
    expect(root.textContent).not.toContain('后段')
  })

  it('fragments 在场但为空：不回落全文（零片段零正文，不误触发全文导出）', () => {
    const root = mountFragments(selectionPayload([]))
    expect(root.querySelector('.vsidian-reading-block')).toBeNull()
  })
})

describe('fileLinkOf：本机真实路径链接', () => {
  it('Windows 盘符与 POSIX 均归一为 file:/// 三斜杠形态', () => {
    expect(fileLinkOf('D:/vault/a b/图.png')).toBe('file:///D:/vault/a b/图.png')
    expect(fileLinkOf('D:\\vault\\图.png')).toBe('file:///D:/vault/图.png')
    expect(fileLinkOf('/home/u/note.pdf')).toBe('file:///home/u/note.pdf')
  })
})

// ---- 双轴评审 P1/P2：远端身份与相对路径的降级链接形态 ----

describe('mountExportDocument：远端身份降级（remoteFs，P1）', () => {
  function mountRemote(overrides: Partial<PdfExportPagePayload>): HTMLElement {
    const root = document.createElement('div')
    document.body.appendChild(root)
    mountExportDocument(root, payloadOf({ remoteFs: true, ...overrides }), {
      images: { resolve: async () => ({ ok: false, reason: 'blocked' }) },
      channel: { send: async (m) => ({ reqId: m.reqId, ok: false, reason: 'blocked' }) },
    })
    return root
  }

  it('远端 fsPath 的媒体/PDF 嵌入：无 file:/// 链接，远端标注 + 路径纯文本', () => {
    const root = mountRemote({
      mediaEmbeds: [
        { inner: '视频丙.mp4', kind: 'media', fsPath: '/home/u/vault/视频丙.mp4' },
        { inner: '文档丁.pdf', kind: 'pdf', fsPath: '/home/u/vault/文档丁.pdf' },
      ],
    })
    // 不伪装本机地址：任何 file 链接都不得出现（规格 §2.3）
    expect(root.querySelector(`a.${PDF_EXPORT_CLASS_NAMES.noticeLink}[href^="file:"]`)).toBeNull()
    const marks = Array.from(root.querySelectorAll(`.${PDF_EXPORT_CLASS_NAMES.noticeRemotePath}`))
    expect(marks).toHaveLength(2)
    expect(marks.every((m) => m.textContent === '远端文件')).toBe(true)
    const notices = Array.from(root.querySelectorAll(`.${PDF_EXPORT_CLASS_NAMES.notice}`))
    expect(notices.some((n) => (n.textContent ?? '').includes('/home/u/vault/视频丙.mp4'))).toBe(true)
    expect(notices.some((n) => (n.textContent ?? '').includes('/home/u/vault/文档丁.pdf'))).toBe(true)
  })

  it('远端 web 嵌入：http(s) 原真实链接保持（远端身份只作用于文件路径目标）', () => {
    const payload = payloadOf({
      remoteFs: true,
      embeds: [],
      embedFailures: [],
    })
    payload.docs[0] = {
      fsPath: '/home/u/vault/笔记甲.md',
      docName: '笔记甲.md',
      text: '![[https://example.com/clip]]',
      version: 3,
    }
    payload.mediaEmbeds = [{ inner: 'https://example.com/clip', kind: 'web', url: 'https://example.com/clip' }]
    const root = document.createElement('div')
    document.body.appendChild(root)
    mountExportDocument(root, payload, {
      images: { resolve: async () => ({ ok: false, reason: 'blocked' }) },
      channel: { send: async (m) => ({ reqId: m.reqId, ok: false, reason: 'blocked' }) },
    })
    const link = root.querySelector<HTMLAnchorElement>(`a.${PDF_EXPORT_CLASS_NAMES.noticeLink}`)
    expect(link?.getAttribute('href')).toBe('https://example.com/clip')
  })

  it('远端正文相对路径媒体/iframe：以所属文档身份解析为绝对远端路径纯文本', () => {
    const payload = payloadOf({
      remoteFs: true,
      embeds: [],
      mediaEmbeds: [],
      embedFailures: [],
    })
    payload.docs[0] = {
      fsPath: '/home/u/vault/笔记甲.md',
      docName: '笔记甲.md',
      text: '<video src="sub/远端视频.mp4"></video>\n\n<iframe src="sub/page.html"></iframe>',
      version: 3,
    }
    const root = document.createElement('div')
    document.body.appendChild(root)
    mountExportDocument(root, payload, {
      images: { resolve: async () => ({ ok: false, reason: 'blocked' }) },
      channel: { send: async (m) => ({ reqId: m.reqId, ok: false, reason: 'blocked' }) },
    })
    expect(root.querySelector('video')).toBeNull()
    expect(root.querySelector('iframe')).toBeNull()
    expect(root.querySelector(`a.${PDF_EXPORT_CLASS_NAMES.noticeLink}`)).toBeNull()
    expect(root.querySelectorAll(`.${PDF_EXPORT_CLASS_NAMES.noticeRemotePath}`)).toHaveLength(2)
    const text = root.textContent ?? ''
    expect(text).toContain('/home/u/vault/sub/远端视频.mp4')
    expect(text).toContain('/home/u/vault/sub/page.html')
  })
})

describe('mountExportDocument：本地相对路径降级（P2）', () => {
  it('相对 src 的 video（剥离 memo）与 iframe 按所属文档解析为真实 file 链接', () => {
    const payload = payloadOf({ embeds: [], mediaEmbeds: [], embedFailures: [] })
    payload.docs[0]!.text = '<video src="sub/影片乙.mp4"></video>\n\n<iframe src="sub/页面丙.html"></iframe>'
    const root = document.createElement('div')
    document.body.appendChild(root)
    mountExportDocument(root, payload, {
      images: { resolve: async () => ({ ok: false, reason: 'blocked' }) },
      channel: { send: async (m) => ({ reqId: m.reqId, ok: false, reason: 'blocked' }) },
    })
    expect(root.querySelector('video')).toBeNull()
    expect(root.querySelector('iframe')).toBeNull()
    const hrefs = Array.from(root.querySelectorAll<HTMLAnchorElement>(`a.${PDF_EXPORT_CLASS_NAMES.noticeLink}`))
      .map((a) => a.getAttribute('href') ?? '')
    // 相对路径以文档目录解析（不再拼成 file:///sub/... 伪根地址）
    expect(hrefs).toContain('file:///D:/vault/sub/影片乙.mp4')
    expect(hrefs).toContain('file:///D:/vault/sub/页面丙.html')
    expect(hrefs.some((href) => href === 'file:///sub/影片乙.mp4' || href === 'file:///sub/页面丙.html')).toBe(false)
  })

  it('data: URI 媒体无可表达真实地址：仅说明，无链接无远端标注', () => {
    const payload = payloadOf({ embeds: [], mediaEmbeds: [], embedFailures: [] })
    payload.docs[0]!.text = '<video src="data:video/mp4;base64,AAAA"></video>'
    const root = document.createElement('div')
    document.body.appendChild(root)
    mountExportDocument(root, payload, {
      images: { resolve: async () => ({ ok: false, reason: 'blocked' }) },
      channel: { send: async (m) => ({ reqId: m.reqId, ok: false, reason: 'blocked' }) },
    })
    expect(root.querySelector('video')).toBeNull()
    expect(root.querySelector(`a.${PDF_EXPORT_CLASS_NAMES.noticeLink}`)).toBeNull()
    expect(root.querySelector(`.${PDF_EXPORT_CLASS_NAMES.noticeRemotePath}`)).toBeNull()
    expect(root.querySelector(`.${PDF_EXPORT_CLASS_NAMES.notice}`)).not.toBeNull()
  })

  it('空地址或 data: 的 media / iframe / pdf / web 降级说明走 *Only 词条且末尾无冒号', () => {
    for (const [code, dict] of [['zh-cn', zhCn], ['en', en]] as const) {
      installLocale(code, dict)
      try {
        const payload = payloadOf({
          embeds: [],
          mediaEmbeds: [
            { inner: '无路径文档.pdf', kind: 'pdf' },
            { inner: '无地址网页', kind: 'web', url: '' },
          ],
          embedFailures: [],
        })
        payload.docs[0]!.text = [
          '<video src="data:video/mp4;base64,AAAA"></video>',
          '',
          '<audio src=""></audio>',
          '',
          '<iframe src="data:text/html,hi"></iframe>',
          '',
          '<iframe src=""></iframe>',
          '',
          '![[无路径文档.pdf]]',
          '',
          '![[无地址网页]]',
        ].join('\n')
        const root = document.createElement('div')
        document.body.appendChild(root)
        mountExportDocument(root, payload, {
          images: { resolve: async () => ({ ok: false, reason: 'blocked' }) },
          channel: { send: async (m) => ({ reqId: m.reqId, ok: false, reason: 'blocked' }) },
        })
        expect(root.querySelector(`a.${PDF_EXPORT_CLASS_NAMES.noticeLink}`)).toBeNull()
        expect(root.querySelector(`.${PDF_EXPORT_CLASS_NAMES.noticeRemotePath}`)).toBeNull()
        const notices = Array.from(root.querySelectorAll<HTMLElement>(`.${PDF_EXPORT_CLASS_NAMES.notice}`))
          .map((n) => n.textContent ?? '')
        expect(notices).toEqual([
          dict['pdfExport.mediaNotice.mediaOnly'],
          dict['pdfExport.mediaNotice.mediaOnly'],
          dict['pdfExport.mediaNotice.iframeOnly'],
          dict['pdfExport.mediaNotice.iframeOnly'],
          dict['pdfExport.mediaNotice.pdfOnly'],
          dict['pdfExport.mediaNotice.webOnly'],
        ])
        for (const text of notices) {
          expect(text.endsWith('：') || text.endsWith(':')).toBe(false)
        }
        root.remove()
      } finally {
        installLocale('zh-cn', zhCn)
      }
    }
  })
})

describe('mediaNoticeTargetOf：降级链接决策矩阵（单一事实源）', () => {
  const DOC = 'D:/vault/笔记甲.md'

  it('http(s) 原样链接；data:/blob: 等 scheme 无可表达地址', () => {
    expect(mediaNoticeTargetOf('https://e.com/v.mp4', DOC, false)).toEqual({ kind: 'link', href: 'https://e.com/v.mp4' })
    expect(mediaNoticeTargetOf('http://e.com/v.mp4', DOC, true)).toEqual({ kind: 'link', href: 'http://e.com/v.mp4' })
    expect(mediaNoticeTargetOf('data:video/mp4;base64,AA', DOC, false)).toEqual({ kind: 'none' })
    expect(mediaNoticeTargetOf('blob:https://e.com/x', DOC, true)).toEqual({ kind: 'none' })
    expect(mediaNoticeTargetOf('', DOC, false)).toEqual({ kind: 'none' })
  })

  it('绝对路径：本地 file:/// 真实链接；远端纯文本（不伪装）', () => {
    expect(mediaNoticeTargetOf('/home/u/v.mp4', DOC, false)).toEqual({ kind: 'link', href: 'file:///home/u/v.mp4' })
    expect(mediaNoticeTargetOf('E:\\media\\x.mp4', DOC, false)).toEqual({ kind: 'link', href: 'file:///E:/media/x.mp4' })
    expect(mediaNoticeTargetOf('/home/u/v.mp4', DOC, true)).toEqual({ kind: 'remote-path', path: '/home/u/v.mp4' })
  })

  it('相对路径以所属文档身份解析；无文档身份则无可表达地址', () => {
    expect(mediaNoticeTargetOf('sub/v.mp4', DOC, false)).toEqual({ kind: 'link', href: 'file:///D:/vault/sub/v.mp4' })
    expect(mediaNoticeTargetOf('sub/v.mp4', DOC, true)).toEqual({ kind: 'remote-path', path: 'D:/vault/sub/v.mp4' })
    expect(mediaNoticeTargetOf('sub/v.mp4', undefined, false)).toEqual({ kind: 'none' })
  })

  it('盘符形态不被误判为 scheme（c:/x 是路径）', () => {
    expect(mediaNoticeTargetOf('C:/media/x.mp4', DOC, false)).toEqual({ kind: 'link', href: 'file:///C:/media/x.mp4' })
  })
})

describe('resolveDocRelativePath：文档身份词法解析', () => {
  it('Windows 与 POSIX 文档身份拼接相对段；. 与 .. 归并', () => {
    expect(resolveDocRelativePath('sub/v.mp4', 'D:/vault/n.md')).toBe('D:/vault/sub/v.mp4')
    expect(resolveDocRelativePath('./sub/../v.mp4', 'D:/vault/n.md')).toBe('D:/vault/v.mp4')
    expect(resolveDocRelativePath('sub\\v.mp4', 'D:/vault/n.md')).toBe('D:/vault/sub/v.mp4')
    expect(resolveDocRelativePath('sub/v.mp4', '/home/u/n.md')).toBe('/home/u/sub/v.mp4')
    expect(resolveDocRelativePath('../v.mp4', '/home/u/n.md')).toBe('/home/v.mp4')
  })
})

describe('mountExportDocument：T06（#626）合并分篇装配', () => {
  const mergeEntry = (
    name: string,
    text: string,
    embeds: PdfExportPagePayload['embeds'] = [],
    embedFailures: PdfExportPagePayload['embedFailures'] = [],
  ) => ({
    doc: { fsPath: `D:/vault/${name}`, docName: name, text, version: 5 },
    embeds,
    mediaEmbeds: [],
    embedFailures,
  })

  function setupMerge(entries: Array<ReturnType<typeof mergeEntry>>, pageBreak: boolean) {
    const payload = payloadOf({
      docs: [
        ...entries.map((entry) => entry.doc),
        ...entries.flatMap((entry) => entry.embeds.map((e) => ({
          fsPath: e.fsPath, docName: e.docName, text: e.text, version: e.version,
        }))),
      ] as PdfExportPagePayload['docs'],
      embeds: entries.flatMap((entry) => entry.embeds),
      merge: { docs: [entries[0]!, ...entries.slice(1)], pageBreak },
    })
    return setup(payload)
  }

  it('分篇容器按清单序挂载，docScope 按篇隔离（不跨篇污染的装配基础）', () => {
    const { root } = setupMerge([
      mergeEntry('甲篇.md', '# 甲篇标题\n\n甲篇正文。'),
      mergeEntry('乙篇.md', '# 乙篇标题\n\n乙篇正文。'),
    ], false)
    const sections = Array.from(root.querySelectorAll<HTMLElement>(`.${PDF_EXPORT_CLASS_NAMES.mergeDoc}`))
    expect(sections).toHaveLength(2)
    expect(sections[0]!.textContent).toContain('甲篇标题')
    expect(sections[1]!.textContent).toContain('乙篇标题')
    // 每篇容器携带来源身份与篇序（资源按篇解析的回查标记 + 书签分段锚）
    expect(sections.map((s) => s.getAttribute('data-vsidian-pdf-merge-fs')))
      .toEqual(['D:/vault/甲篇.md', 'D:/vault/乙篇.md'])
    expect(sections.map((s) => s.getAttribute('data-vsidian-pdf-merge-index'))).toEqual(['0', '1'])
    expect(new Set(sections.map((s) => s.dataset['vsidianDocScope'])).size).toBe(2)
  })

  it('每篇另起一页：非首篇带 mergeBreak 修饰类，首篇不带；关闭时全体无', () => {
    const { root: onRoot } = setupMerge([
      mergeEntry('甲篇.md', '# 甲'),
      mergeEntry('乙篇.md', '# 乙'),
      mergeEntry('丙篇.md', '# 丙'),
    ], true)
    const onSections = Array.from(onRoot.querySelectorAll<HTMLElement>(`.${PDF_EXPORT_CLASS_NAMES.mergeDoc}`))
    expect(onSections.map((s) => s.classList.contains(PDF_EXPORT_CLASS_NAMES.mergeBreak)))
      .toEqual([false, true, true])

    const { root: offRoot } = setupMerge([
      mergeEntry('甲篇.md', '# 甲'),
      mergeEntry('乙篇.md', '# 乙'),
    ], false)
    expect(Array.from(offRoot.querySelectorAll(`.${PDF_EXPORT_CLASS_NAMES.mergeBreak}`))).toEqual([])
    // 分页规则由 pdfExportPage.css 契约钉住（break-before: page——样式注入
    // 失效时类名断言照样通过的防线）
    const css = readFileSync('src/webview/pdfExportPage.css', 'utf8')
    expect(css).toMatch(/\.vsidian-pdf-merge-break\s*\{[^}]*break-before:\s*page/)
  })

  it('标题埋点挂篇序（data-vsidian-heading-doc）；嵌入展开内的标题随宿主篇', () => {
    const { root } = setup()
    expect(root.querySelector(`[${PDF_EXPORT_HEADING_DOC_ATTR}]`)).toBeNull()

    const withEmbed = setupMerge([
      mergeEntry('甲篇.md', '# 甲篇标题\n\n![[共享笔记]]', [
        { inner: '共享笔记', fsPath: 'D:/vault/共享笔记.md', docName: '共享笔记.md', text: '## 共享内标题\n\n共享正文。', version: 9 },
      ]),
      mergeEntry('乙篇.md', '# 乙篇标题'),
    ], true)
    const withDoc = Array.from(withEmbed.root.querySelectorAll<HTMLElement>(`[${PDF_EXPORT_HEADING_DOC_ATTR}]`))
    // 文本对照宿主 readHeadingMarks 的 trim 口径（jsdom 下标题块尾带换行）
    expect(withDoc.map((m) => (m.textContent ?? '').trim())).toEqual(['甲篇标题', '共享内标题', '乙篇标题'])
    expect(withDoc.map((m) => m.getAttribute(PDF_EXPORT_HEADING_DOC_ATTR))).toEqual(['0', '0', '1'])
  })

  it('按篇嵌入消费：两篇同 inner 各自命中自己的嵌入目标（不跨篇混配）', () => {
    const { root } = setupMerge([
      mergeEntry('甲篇.md', '![[笔记]]', [
        { inner: '笔记', fsPath: 'D:/vault/a/笔记.md', docName: '笔记.md', text: 'A 篇的笔记正文。', version: 1 },
      ]),
      mergeEntry('乙篇.md', '![[笔记]]', [
        { inner: '笔记', fsPath: 'D:/vault/b/笔记.md', docName: '笔记.md', text: 'B 篇的笔记正文。', version: 1 },
      ]),
    ], false)
    const sections = Array.from(root.querySelectorAll<HTMLElement>(`.${PDF_EXPORT_CLASS_NAMES.mergeDoc}`))
    expect(sections[0]!.textContent).toContain('A 篇的笔记正文。')
    expect(sections[1]!.textContent).toContain('B 篇的笔记正文。')
  })

  it('按篇图片身份：各篇相对图片以本篇 fsPath 解析', async () => {
    const { root, images } = setupMerge([
      mergeEntry('甲篇.md', '![甲图](a.png)'),
      mergeEntry('乙篇.md', '![乙图](b.png)'),
    ], false)
    await settleImages(root)
    expect(images).toContainEqual({ src: 'a.png', sourceFsPath: 'D:/vault/甲篇.md' })
    expect(images).toContainEqual({ src: 'b.png', sourceFsPath: 'D:/vault/乙篇.md' })
  })

  it('按篇预取失败：命中篇呈现失败说明并入失败清单', () => {
    const { root, handle } = setupMerge([
      mergeEntry('甲篇.md', '![[缺失甲]]', [], [{ inner: '缺失甲', reason: 'not-found' }]),
      mergeEntry('乙篇.md', '乙篇正文。'),
    ], false)
    expect(handle.failures).toEqual([{ kind: 'embed', item: '缺失甲', reason: 'not-found' }])
    expect(root.textContent).toContain('缺失甲')
  })
})


describe('PDF 面图片尺寸后缀（尺寸语义随 Reading 管线自动生效——#642 核实钉住）', () => {
  const sizePayload = (overrides: Partial<PdfExportPagePayload> = {}): PdfExportPagePayload => ({
    docs: [{
      fsPath: 'D:/vault/笔记甲.md',
      docName: '笔记甲.md',
      text: [
        '宽：![图|300](local.png)',
        '',
        '双轴：![图|300x200](dual.png)',
        '',
        '百分比：![图|50%](pct.png)',
        '',
        '双链嵌入：![[embed-img.png|300]]',
        '',
        '非法宽：![图|0](zero.png)',
        '',
        '非法百分比：![图|2000%](over.png)',
      ].join('\n'),
      version: 3,
    }],
    embeds: [],
    mediaEmbeds: [],
    embedFailures: [],
    style: { dark: false, vars: {}, reading: {} },
    snippets: [],
    breaks: false,
    mermaidUri: '',
    resBase: '',
    locale: 'zh-cn',
    ...overrides,
  })

  const imgByRawSrc = (root: HTMLElement, raw: string): HTMLImageElement | undefined =>
    Array.from(root.querySelectorAll<HTMLImageElement>('img'))
      .find((i) => i.dataset['vsidianImgSrc'] === raw)

  it('像素单轴：width 属性随装配生效，等比无 height', () => {
    const { root } = setup(sizePayload())
    const img = imgByRawSrc(root, 'local.png')
    expect(img).toBeDefined()
    expect(img!.getAttribute('width')).toBe('300')
    expect(img!.hasAttribute('height')).toBe(false)
    expect(img!.hasAttribute(IMAGE_SIZE_PCT_ATTR)).toBe(false)
  })

  it('像素双轴：width 与 height 同时生效（拉伸语义）', () => {
    const { root } = setup(sizePayload())
    const img = imgByRawSrc(root, 'dual.png')
    expect(img).toBeDefined()
    expect(img!.getAttribute('width')).toBe('300')
    expect(img!.getAttribute('height')).toBe('200')
  })

  it('百分比：装载前 N% 占位 + 标记，装载后按固有宽折算 px', async () => {
    const { root } = setup(sizePayload())
    const img = imgByRawSrc(root, 'pct.png')
    expect(img).toBeDefined()
    expect(img!.getAttribute(IMAGE_SIZE_PCT_ATTR)).toBe('50')
    expect(img!.getAttribute('style')).toContain('width:50%')
    await settleImages(root)
    expect(img!.getAttribute('style')).toContain('320px')
  })

  it('双链嵌入图片：与普通 Markdown 图片同管线携带尺寸', () => {
    const { root } = setup(sizePayload())
    const img = imgByRawSrc(root, 'embed-img.png')
    expect(img).toBeDefined()
    expect(img!.getAttribute('width')).toBe('300')
  })

  it('非法值降级：无尺寸属性、无折算标记、后缀留在原文', () => {
    const { root } = setup(sizePayload())
    const zero = imgByRawSrc(root, 'zero.png')
    expect(zero).toBeDefined()
    expect(zero!.hasAttribute('width')).toBe(false)
    expect(zero!.hasAttribute(IMAGE_SIZE_PCT_ATTR)).toBe(false)
    const over = imgByRawSrc(root, 'over.png')
    expect(over).toBeDefined()
    expect(over!.hasAttribute('width')).toBe(false)
    expect(over!.hasAttribute(IMAGE_SIZE_PCT_ATTR)).toBe(false)
  })

  it('嵌入展开的 B 文内图片：尺寸同样生效（一层展开同管线）', async () => {
    const { root } = setup(sizePayload({
      docs: [{
        fsPath: 'D:/vault/笔记甲.md',
        docName: '笔记甲.md',
        text: '![[嵌入乙]]',
        version: 3,
      }],
      embeds: [{
        inner: '嵌入乙',
        fsPath: 'D:/vault/嵌入乙.md',
        docName: '嵌入乙.md',
        text: '![乙内图|50%](inside.png)',
        version: 9,
      }],
    }))
    const img = imgByRawSrc(root, 'inside.png')
    expect(img).toBeDefined()
    expect(img!.getAttribute(IMAGE_SIZE_PCT_ATTR)).toBe('50')
    await settleImages(root)
    expect(img!.getAttribute('style')).toContain('320px')
  })
})
