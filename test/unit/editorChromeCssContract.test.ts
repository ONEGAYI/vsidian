// @vitest-environment jsdom
// 编辑器铬件明暗主题自适应契约：CM6 dark 声明随宿主 body 主题 class
// 动态跟随（mount 初始判定 + MutationObserver 热切换）。光标/选区颜色
// 分两层（#237 起 drawSelection 在场）：多光标开→绘制层 .cm-cursor 颜色
// 与原生 caret 时代同由 baseTheme 内建变体接管（light: black / dark:
// #ddd / white），选区背景经 VSCode 主题变量落色——不在 CSS 硬编码颜色
// （#34 验收决议：深色主题黑底黑光标的根治方式）。
// jsdom 无 CSS 引擎，行为断言走 EditorView.darkTheme facet 实值；
// 另以源文本钉子守住 main.css 不回退到硬编码颜色方案。
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { EditorView } from '@codemirror/view'
import {
  WebviewSyncController,
  isVscodeDarkBody,
  type VsCodeBridge,
} from '../../src/webview/syncController'
import type { WebviewToHost } from '../../src/shared/protocol'

const css = readFileSync(path.resolve(process.cwd(), 'src/webview/main.css'), 'utf8')

function makeBridge(): VsCodeBridge {
  const sent: WebviewToHost[] = []
  const bridge: VsCodeBridge = {
    postMessage: (m) => sent.push(m as WebviewToHost),
    getState: () => undefined,
    setState: () => undefined,
  }
  return bridge
}

/** MutationObserver 回调在微任务后派发；宏任务必在其后 */
function settle(): Promise<void> {
  return new Promise((r) => setTimeout(r, 0))
}

function darkFacet(c: WebviewSyncController): boolean | undefined {
  return c.getView()?.state.facet(EditorView.darkTheme)
}

describe('宿主明暗主题判定（isVscodeDarkBody）', () => {
  function bodyWith(...classes: string[]): HTMLElement {
    const el = document.createElement('body')
    el.classList.add(...classes)
    return el
  }

  it('深色与暗色高对比为暗；浅色与亮色高对比及无标记为亮', () => {
    expect(isVscodeDarkBody(bodyWith('vscode-dark', 'vscode-theme'))).toBe(true)
    expect(isVscodeDarkBody(bodyWith('vscode-high-contrast'))).toBe(true)
    expect(isVscodeDarkBody(bodyWith('vscode-light', 'vscode-theme'))).toBe(false)
    expect(isVscodeDarkBody(bodyWith('vscode-high-contrast-light'))).toBe(false)
    expect(isVscodeDarkBody(bodyWith('vscode-theme'))).toBe(false)
  })
})

describe('CM6 dark 声明随宿主主题热跟随', () => {
  let controller: WebviewSyncController | undefined

  beforeEach(() => {
    document.body.className = ''
    controller = new WebviewSyncController(makeBridge())
    controller.mount(document.createElement('div'))
  })

  afterEach(() => {
    controller?.dispose()
    controller = undefined
    document.body.className = ''
  })

  it('初始无主题 class 时为亮色声明', () => {
    expect(darkFacet(controller!)).toBe(false)
  })

  it('body 加 vscode-dark 后热切换为 dark，移除后回落', async () => {
    document.body.classList.add('vscode-dark')
    await settle()
    expect(darkFacet(controller!)).toBe(true)
    document.body.classList.remove('vscode-dark')
    await settle()
    expect(darkFacet(controller!)).toBe(false)
  })

  it('暗色高对比（vscode-high-contrast）同样激活，亮色高对比不激活', async () => {
    document.body.classList.add('vscode-high-contrast')
    await settle()
    expect(darkFacet(controller!)).toBe(true)
    document.body.classList.replace('vscode-high-contrast', 'vscode-high-contrast-light')
    await settle()
    expect(darkFacet(controller!)).toBe(false)
  })

  it('dispose 后不再跟随主题变化（观察者已断开、view 已销毁）', async () => {
    const disconnectSpy = vi.spyOn(MutationObserver.prototype, 'disconnect')
    const c = controller!
    try {
      c.dispose()
      controller = undefined
      expect(disconnectSpy, 'dispose 应断开 body 主题观察者').toHaveBeenCalled()
      expect(c.getView(), 'dispose 后 EditorView 应已销毁').toBeUndefined()
      // 断开后主题变化不应再触发任何跟随（此处仅验证无异常路径）
      document.body.classList.add('vscode-dark')
      await settle()
    } finally {
      disconnectSpy.mockRestore()
    }
  })
})

describe('光标与选区颜色按主题适配（main.css 源文本；#237 起 drawSelection 在场）', () => {
  it('字符补绘继续采用聚焦与失焦主题色，代码旧补绘保持唯一着色', () => {
    const bodies = [...css.matchAll(/[^{}]*\.vsidian-selection-text\s*\{([^}]*)\}/g)]
      .map(match => match[1]!)
    expect(bodies.filter(body => /--vscode-editor-selectionBackground/.test(body))).toHaveLength(1)
    expect(bodies.filter(body => /--vscode-editor-inactiveSelectionBackground/.test(body))).toHaveLength(1)
    expect(css).toMatch(/\.vsidian-code-selection \.vsidian-selection-text\s*\{\s*background-color:\s*transparent;/)
  })
  it('原生 caret 仅在零宽格、格区与表外落点让位；绘制光标与选区颜色沿主题', () => {
    // 原有零宽格、格区让位保留；表外落点使用独立绘制的边沿中央光标。
    expect(css.match(/caret-color\s*:\s*transparent/g)).toHaveLength(3)
    expect(css).toMatch(/\.vsidian-table-boundary-active \.cm-content\s*\{\s*caret-color:\s*transparent;/)
    expect(css).toMatch(/\.vsidian-table-boundary\s*\{[^}]*background:\s*var\(--vscode-focusBorder\)/)
    expect(css).toMatch(/\.vsidian-table-cell-input-caret\s*\{[^}]*background:\s*var\(--vscode-editorCursor-foreground, currentColor\)/)
    expect(css).toMatch(/#app \.cm-editor \.cm-content:has\(\.vsidian-table-grid-empty-active\)\s*\{\s*caret-color:\s*transparent;/)
    expect(css).toMatch(/#app \.cm-editor \.cm-content:has\(\.vsidian-table-region-cell\)\s*\{\s*caret-color:\s*transparent;/)
    expect(css).toMatch(/\.vsidian-table-grid-empty-active::after[\s\S]*?border-left:\s*1px solid currentColor;/)
    // #252 格区在场时锚点格光标让位的三条规则：绘制光标隐藏、原生 caret
    // 透明（上一条 toMatch）、零宽假光标隐藏（特异性 1 id + 5 class，须
    // 盖过假光标聚焦显示规则的 1 id + 4 class——回归用 display:none 裸
    // 规则会在特异性对决中静默失效）
    expect(css).toMatch(/#app \.cm-editor:has\(\.vsidian-table-region-cell\) \.cm-cursorLayer \.cm-cursor\s*\{\s*display:\s*none;/)
    expect(css).toMatch(/#app \.cm-editor:has\(\.vsidian-table-region-cell\) \.cm-scroller \.cm-content \.vsidian-table-grid-empty-active::after\s*\{\s*display:\s*none;/)
    // #237 绘制光标（.cm-cursor）：main.css 只允许几何规则（空格活动格
    // 去重的 display:none），颜色（border/caret/background）仍由 baseTheme
    // 明暗变体接管——防硬编码颜色回潮（只查规则体，注释文字不参与匹配）
    const cursorRuleBodies = [...css.matchAll(/[^{}]*\.cm-cursor[^{}]*\{([^}]*)\}/g)]
      .map((match) => match[1] ?? '')
    expect(cursorRuleBodies.length, '#237 空格活动格的绘制光标去重规则应在场').toBeGreaterThan(0)
    for (const body of cursorRuleBodies) {
      expect(body, '绘制光标颜色须归 baseTheme，main.css 不得硬编码')
        .not.toMatch(/(?:^|[\s;])(?:border|background|(?:caret-)?color)[a-z-]*\s*:/)
    }
    // #237 绘制选区背景（.cm-selectionBackground）：必须经 VSCode 主题变量
    // 落色（聚焦/失焦两态各一条），不得硬编码色值；#484 起另有一条非颜色
    // 的 display:none 隐藏规则（表格感知层接管，原生块仅不再可见），同选择器
    // 分流断言
    const selectionBodies = [...css.matchAll(/[^{}]*\.cm-selectionBackground[^{}]*\{([^}]*)\}/g)]
      .map((match) => match[1] ?? '')
    const selectionColorBodies = selectionBodies.filter((body) => /background\s*:/.test(body))
    const selectionHideBodies = selectionBodies.filter((body) => !/background\s*:/.test(body))
    expect(selectionColorBodies.length, '聚焦/失焦两条选区背景颜色规则应在场').toBe(2)
    for (const body of selectionColorBodies) {
      // 变量实名：聚焦 selectionBackground（小写 s）/ 失焦 inactiveSelectionBackground
      expect(body).toMatch(/background:\s*var\(--vscode-editor-(?:inactiveS|s)electionBackground/)
      // 硬编码检查剥掉 var() 整体（含其回退色）再做——回退色近似 VSCode
      // 默认主题，与 line 55/238 等既有 var(--vscode-*, 回退色) 惯例同款，
      // 不算硬编码；剥后不得再残留独立色值。var() 内层回退可嵌一层函数
      // （rgba(...)），剥壳正则按一层嵌套展开
      const stripped = body.replace(/var\([^()]*(?:\([^()]*\)[^()]*)*\)/g, '')
      expect(stripped, '选区背景不得硬编码色值（var() 回退除外）')
        .not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgba?\(/)
    }
    // #484 原生块隐藏：唯一非颜色规则，且必须 :has(.cm-selectionLayer) 限定
    // （drawSelection 在场才隐藏；多光标关闭整组退出回到原生 ::selection 路径）
    expect(selectionHideBodies.length, '原生选区块只允许 #484 的 display:none 隐藏规则').toBe(1)
    expect(css).toMatch(
      /#app \.cm-editor:has\(\.cm-selectionLayer\) \.cm-selectionLayer \.cm-selectionBackground\s*\{\s*display:\s*none;/)
    // #484 自建层块（.vsidian-selection-background）：与原生块同款两态主题变量
    // 落色、同样不得硬编码——接管绘制不得绕开选区颜色契约
    const ownBodies = [...css.matchAll(/[^{}]*\.vsidian-selection-background[^{}]*\{([^}]*)\}/g)]
      .map((match) => match[1] ?? '')
    expect(ownBodies.length, '自建层聚焦/失焦两条选区背景规则应在场').toBe(2)
    for (const body of ownBodies) {
      expect(body).toMatch(/background:\s*var\(--vscode-editor-(?:inactiveS|s)electionBackground/)
      const stripped = body.replace(/var\([^()]*(?:\([^()]*\)[^()]*)*\)/g, '')
      expect(stripped, '自建层选区背景不得硬编码色值（var() 回退除外）')
        .not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgba?\(/)
    }
  })
})


describe('预览地图原生滚条 CSS 契约', () => {
  it('滚条常驻紧凑态，圆角滑块与上下箭头有独立形态', () => {
    expect(css).toMatch(/\.vsidian-minimap-scrollbar-only\s*\{\s*width:\s*var\(--_vsidian-minimap-rail\)/)
    expect(css).toMatch(/\.vsidian-minimap-scrollbar-thumb\s*\{\s*border-radius:\s*999px/)
    expect(css).toMatch(/\.vsidian-minimap-scroll-step::before\s*\{[^}]*border-bottom:\s*5px solid currentColor/)
    expect(css).toMatch(/\.vsidian-minimap-scroll-step\[data-direction="down"\]::before\s*\{[^}]*border-top:\s*5px solid currentColor/)
  })
  it('主滚动口始终复位宿主颜色，并仅将竖向 WebKit 槽宽归零', () => {
    const surfaces = [
      '#app .vsidian-editor-row.vsidian-scrollbar-active > .vsidian-view-live > .cm-editor > .cm-scroller',
      '#app .vsidian-editor-row.vsidian-scrollbar-active > .vsidian-view-reading',
    ]
    const blocks = css.replace(/\/\*[\s\S]*?\*\//g, '').match(/[^{}]+\{[^{}]*\}/g) ?? []
    for (const suffix of ['', '::-webkit-scrollbar:vertical']) {
      const block = blocks.find(block => surfaces.every(selector =>
        block.split('{')[0]?.split(',').map(value => value.trim()).includes(selector + suffix)))
      expect(block).toBeDefined()
      expect(block?.split('{')[1]).toMatch(suffix ? /width:\s*0;/ : /scrollbar-color:\s*auto;/)
      expect(block?.split('{')[1]).not.toMatch(/(?:overflow|scrollbar-width|height|display):/)
    }
  })
})
