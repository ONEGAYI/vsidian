import { describe, expect, it } from 'vitest'
import { cssRule, cssRuleExact, readMainCss } from './cssContract'

const css = readMainCss()
const rule = (selector: string): string => cssRule(css, selector)

describe('主 Live Git 装订线 CSS 契约', () => {
  it('经公开变量消费宿主主色和次级色，次级色逐项回落', () => {
    for (const kind of ['added', 'modified', 'deleted']) {
      expect(css).toContain(`--vsidian-git-gutter-${kind}: var(--vscode-editorGutter-${kind}Background,`)
      expect(css).toContain(`--vsidian-git-gutter-${kind}-staged: var(--vscode-editorGutter-${kind}SecondaryBackground, var(--vsidian-git-gutter-${kind}))`)
      expect(css).toContain(`color: var(--vsidian-git-gutter-${kind})`)
      expect(css).toContain(`color: var(--vsidian-git-gutter-${kind}-staged)`)
    }
  })

  it('地图变更条贴左缘，零占位、零指针命中', () => {
    const ink = rule('.vsidian-minimap-git')
    expect(ink).toContain('position: absolute')
    expect(ink).toContain('left: 0')
    expect(ink).toContain('pointer-events: none')
  })

  it('列宽恒为零；绝对定位的标记按行号间距或正文留白锚定', () => {
    const gutter = rule('.vsidian-git-gutter')
    expect(gutter).toMatch(/\bwidth: 0;/)
    expect(gutter).toContain('min-width: 0;')
    expect(gutter).toContain('overflow: visible')
    expect(gutter).toContain('pointer-events: none')
    expect(rule('.vsidian-git-gutter .cm-gutterElement')).toContain('position: relative')
    const marker = rule('#app .vsidian-git-gutter-marker')
    expect(marker).toContain('position: absolute')
    expect(marker).toContain('left: calc(-1 * var(--vsidian-content-padding-inline))')
    expect(marker).toContain('--_git-gutter-room: max(0px, calc(var(--vsidian-content-padding-inline) - var(--vsidian-fold-arrow-width) - 1px));')
    const numbered = rule('.cm-lineNumbers ~ .vsidian-git-gutter .vsidian-git-gutter-marker')
    expect(numbered).toContain('--_git-gutter-offset: clamp(0px, calc(var(--vsidian-ln-gap) - var(--vsidian-fold-arrow-width) - 8px), 3px);')
    expect(numbered).toContain('left: calc(-1 * var(--vsidian-ln-gap) + var(--_git-gutter-offset))')
    expect(numbered).toContain('var(--vsidian-fold-arrow-width) - var(--_git-gutter-offset) - 1px')
  })

  it('斜纹、空心描边与悬停过渡不会把旧宿主的 staged 误画成实心', () => {
    expect(rule('.vsidian-git-gutter-bar[data-layer="staged"]')).toContain('repeating-linear-gradient(-45deg')
    expect(rule('.vsidian-git-gutter-deletion[data-layer="staged"] polygon')).toContain('fill: none')
    expect(rule('.vsidian-git-gutter-deletion[data-layer="staged"] polygon')).toContain('stroke: currentColor')
    const bar = cssRuleExact(css, '#app .vsidian-git-gutter-bar')
    expect(bar).toContain('transition: width')
    expect(bar).toContain('max-width: var(--_git-gutter-room)')
    expect(cssRuleExact(css, '#app .vsidian-git-gutter-deletion')).toContain('transition: transform')
    expect(rule('.vsidian-git-gutter-deletion-slot')).toMatch(/width: min\(.*var\(--_git-gutter-room\) \/ 1\.16\)/)
  })

  it('双层竖条只命中底层，悬停底层时两条相邻竖条同步加宽', () => {
    const bar = '#app .vsidian-git-gutter-bar'
    const underlay = `${bar}[data-underlay]`
    const adjacent = ' + .vsidian-git-gutter-bar'
    const base = cssRuleExact(css, bar)
    expect(base).toContain('width: 3px;')
    expect(base).toContain('pointer-events: auto;')
    expect(cssRuleExact(css, `${bar}:hover`)).toContain('width: 5px;')
    expect(rule(underlay)).toContain('width: 4.5px;')
    const overlay = rule(underlay + adjacent)
    expect(overlay).toContain('width: 2px;')
    expect(overlay).toContain('pointer-events: none;')
    expect(rule(`${underlay}:hover`)).toContain('width: 7px;')
    expect(rule(`${underlay}:hover${adjacent}`)).toContain('width: 3.5px;')
  })
})
