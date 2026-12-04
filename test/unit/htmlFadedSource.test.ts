// #743 源码淡显：隐身片段判定矩阵（纯函数直驱 jsdom）。隐身 = 渲染后没有任何
// 可见输出：没有非空白的可渲染文字，且没有自带形状的元素；文字不计的子树与
// 行内隐藏的元素不计。按源码形态判定（2026-12-03 访谈 Q13 选 A）——靠类名在
// CSS 里隐藏的内容按有内容处理。配对容器另看 Markdown 窗格源文。
// @vitest-environment jsdom
import { describe, it, expect } from 'vitest'
import { EditorState } from '@codemirror/state'
import {
  HTML_FADED_SOURCE_CLASS,
  htmlFragmentIsInvisible,
  liveHtmlFadedSource,
  liveHtmlFadedSourceOf,
  pairedContainerIsInvisible,
  syncFadedSource,
} from '../../src/webview/htmlFadedSource'
import { htmlBlockRenderHtml, htmlInlineRenderHtml } from '../../src/webview/htmlSanitize'

const el = (html: string): HTMLElement => {
  const holder = document.createElement('div')
  holder.innerHTML = html
  return holder
}
/** 按源码判定（测试辅助）：经生产净化出口装配后，对产物调用生产的判定函数 */
const sourceIsInvisible = (source: string, kind: 'block' | 'inline'): boolean => {
  const holder = document.createElement('div')
  holder.innerHTML = kind === 'block' ? htmlBlockRenderHtml(source) : htmlInlineRenderHtml(source)
  return htmlFragmentIsInvisible(holder)
}
const block = (source: string) => sourceIsInvisible(source, 'block')
const inline = (source: string) => sourceIsInvisible(source, 'inline')

describe('#743 隐身片段判定：净化产物 DOM', () => {
  it('开关 facet 缺省关；装配后读取面回传装配值', () => {
    expect(liveHtmlFadedSourceOf(EditorState.create())).toBe(false)
    expect(liveHtmlFadedSourceOf(EditorState.create({ extensions: liveHtmlFadedSource(true) }))).toBe(true)
    expect(liveHtmlFadedSourceOf(EditorState.create({ extensions: liveHtmlFadedSource(false) }))).toBe(false)
  })

  it('空锚点、空元素、纯空白、<br>：隐身', () => {
    expect(inline('<a id="x"></a>')).toBe(true)
    expect(inline('<span id="s"> </span>')).toBe(true)
    expect(block('<div>\n  <a id="原生插件升级"></a>\n</div>')).toBe(true)
    expect(block('<br>')).toBe(true)
    expect(block('<p><br></p>')).toBe(true)
    expect(block('<!-- 注释 --><span></span>')).toBe(true)
  })

  it('有非空白可渲染文字：不隐身', () => {
    expect(inline('<span>文字</span>')).toBe(false)
    expect(block('<div>\n  <span>说明</span>\n</div>')).toBe(false)
    expect(block('<details><summary>标题</summary></details>')).toBe(false)
    expect(inline('<a id="x">链</a>')).toBe(false)
  })

  it('自带形状的元素：不隐身', () => {
    const shapes = [
      '<img src="a.png">', '<picture><source srcset="a.png"></picture>',
      '<svg width="10" height="10"></svg>', '<math><mi>x</mi></math>', '<hr>',
      '<iframe src="a.html"></iframe>', '<video src="a.mp4"></video>', '<audio src="a.mp3"></audio>',
      '<canvas></canvas>', '<embed src="a">', '<object data="a"></object>',
      '<input type="text">', '<input type="checkbox">', '<button></button>', '<select></select>',
      '<textarea></textarea>', '<meter></meter>', '<progress></progress>',
    ]
    for (const tag of shapes) {
      expect(htmlFragmentIsInvisible(el(tag)), tag).toBe(false)
    }
  })

  it('文字不计的子树：script/style/template/title/head/noscript', () => {
    expect(htmlFragmentIsInvisible(el('<style>.a { color: red }</style>'))).toBe(true)
    expect(block('<div>\n<style>.a { color: red }</style>\n</div>'), '容器内的 style 同样不计').toBe(true)
    expect(htmlFragmentIsInvisible(el('<template><p>模板文字</p></template>'))).toBe(true)
    expect(htmlFragmentIsInvisible(el('<title>标题文字</title>'))).toBe(true)
    expect(htmlFragmentIsInvisible(el('<script>var x = 1</script>'))).toBe(true)
    expect(htmlFragmentIsInvisible(el('<noscript>请启用脚本</noscript>'))).toBe(true)
    expect(htmlFragmentIsInvisible(el('<head><title>t</title></head>')), '嵌套在 head 里的 title 同样不计').toBe(true)
  })

  it('行内隐藏的元素不计：hidden 属性、display:none、visibility:hidden', () => {
    expect(htmlFragmentIsInvisible(el('<div hidden><span>隐藏文字</span></div>'))).toBe(true)
    expect(htmlFragmentIsInvisible(el('<span style="display: none">隐藏</span>'))).toBe(true)
    expect(htmlFragmentIsInvisible(el('<span style="visibility: hidden">隐藏</span>'))).toBe(true)
    expect(htmlFragmentIsInvisible(el('<span style="display: none">隐藏</span><img src="a.png">')),
      '隐藏之外仍有形状 → 不隐身').toBe(false)
  })

  it('#743 第4轮：行内隐藏按解析后的声明，覆写、注释和自定义属性字符串各按实际语义处理', () => {
    expect(block('<div style="display: none; display: block">可见</div>')).toBe(false)
    expect(inline('<span style="display: /* 注释 */ none">隐藏</span>')).toBe(true)
    expect(block('<div style="--sample: &quot;x; display:none; y&quot;">可见</div>')).toBe(false)
    expect(inline('<span style="display: none !important; display: inline">隐藏</span>')).toBe(true)
  })

  it('hidden 的 input 不算形状', () => {
    expect(block('<input type="hidden" name="a" value="1">')).toBe(true)
  })

  it('已知边界：靠类名在 CSS 里隐藏的内容按有内容处理（不隐身）', () => {
    expect(htmlFragmentIsInvisible(el('<div class="hidden-by-css">内容</div>'))).toBe(false)
  })

  it('排除子树：配对容器的 Markdown 窗格不计入外壳判定', () => {
    const root = el('<details><summary> </summary><div class="pane"><p>窗格文字</p></div></details>')
    expect(htmlFragmentIsInvisible(root), '不排除时不隐身').toBe(false)
    expect(htmlFragmentIsInvisible(root, [root.querySelector('.pane')!]), '排除窗格后隐身').toBe(true)
  })
})

describe('#743 隐身片段判定：按源码（经净化）', () => {
  it('script-only 与纯 style 片段经净化走源码回退——已有可见源码，不隐身（纯 style 块本就不发装饰）', () => {
    expect(block('<script>alert(1)</script>')).toBe(false)
    expect(block('<style>.a { color: red }</style>')).toBe(false)
    expect(inline('<script>evil()</script>')).toBe(false)
  })

  it('<link>、<meta> 被净化剥离后走源码回退——已有可见源码，不隐身', () => {
    expect(block('<link rel="stylesheet" href="a.css">')).toBe(false)
    expect(block('<meta charset="utf-8">')).toBe(false)
    expect(block('<div>\n  <meta name="x" content="1">\n</div>'), '容器内只有 meta → 没有可见输出 → 隐身').toBe(true)
  })

  it('被净化剥离事件属性不影响判定（空锚点仍隐身）', () => {
    expect(inline('<a id="x" onclick="evil()"></a>')).toBe(true)
  })
})

describe('#743 配对容器判定', () => {
  const source = ['<details>', '<summary> </summary>', '', '- 列表项', '', '</details>'].join('\n')
  const paneStart = source.indexOf('- 列表项')
  const paneEnd = paneStart + '- 列表项'.length

  it('任一 Markdown 窗格源文含非空白字符：不隐身', () => {
    const root = el('<details><summary> </summary><div class="pane"></div></details>')
    expect(pairedContainerIsInvisible(root, source, [{ start: paneStart, end: paneEnd }], [root.querySelector('.pane')!]))
      .toBe(false)
  })

  it('窗格源文全空白且外壳无可见输出：隐身', () => {
    const blank = ['<details>', '<summary> </summary>', '', '   ', '', '</details>'].join('\n')
    const ws = blank.indexOf('   ')
    const root = el('<details><summary> </summary><div class="pane"></div></details>')
    expect(pairedContainerIsInvisible(root, blank, [{ start: ws, end: ws + 3 }], [root.querySelector('.pane')!]))
      .toBe(true)
  })

  it('外壳有可见文字（如折叠标题）：不隐身，即使窗格全空白', () => {
    const root = el('<details><summary>标题</summary><div class="pane"></div></details>')
    expect(pairedContainerIsInvisible(root, source, [{ start: paneStart, end: paneEnd }], [root.querySelector('.pane')!]))
      .toBe(false)
  })
})

describe('#743 淡显副本元素', () => {
  it('纯文本 code 元素：源码按文本写入（不解析标签），保留缩进', () => {
    const host = document.createElement('div')
    const content = host.appendChild(document.createElement('div'))
    syncFadedSource(content, '<div>\n  <a id="x"></a>\n</div>')
    const copy = content.nextElementSibling!
    expect(copy.tagName).toBe('CODE')
    expect(copy.classList.contains(HTML_FADED_SOURCE_CLASS)).toBe(true)
    expect(copy.textContent).toBe('<div>\n  <a id="x"></a>\n</div>')
    expect(copy.childElementCount, '源码中的标签不成为 DOM').toBe(0)
    expect(host.lastElementChild).toBe(copy)
  })
})
