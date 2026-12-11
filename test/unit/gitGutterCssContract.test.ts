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
    const numbered = rule('.cm-lineNumbers ~ .vsidian-git-gutter .vsidian-git-gutter-marker')
    expect(numbered).toMatch(/--_git-gutter-offset: clamp\(0px, .*var\(--vsidian-ln-gap\).*var\(--vsidian-fold-arrow-width\).*3px\);/)
    expect(numbered).toContain('left: calc(-1 * var(--vsidian-ln-gap) + var(--_git-gutter-offset))')
    expect(numbered).toContain('var(--vsidian-fold-arrow-width) - var(--_git-gutter-offset) - 1px')
  })

  it('斜纹、空心描边与悬停过渡不会把旧宿主的 staged 误画成实心', () => {
    expect(rule('.vsidian-git-gutter-bar[data-layer="staged"]')).toContain('repeating-linear-gradient(-45deg')
    expect(rule('.vsidian-git-gutter-deletion[data-layer="staged"] polygon')).toContain('fill: none')
    expect(rule('.vsidian-git-gutter-deletion[data-layer="staged"] polygon')).toContain('stroke: currentColor')
    const bar = rule('#app .vsidian-git-gutter-bar')
    expect(bar).toContain('transition: width')
    expect(bar).toContain('max-width: var(--_git-gutter-room)')
    expect(cssRuleExact(css, '#app .vsidian-git-gutter-deletion')).toContain('transition: transform')
    expect(rule('.vsidian-git-gutter-deletion-slot')).toMatch(/width: min\(.*var\(--_git-gutter-room\) \/ 1\.16\)/)
  })
})
