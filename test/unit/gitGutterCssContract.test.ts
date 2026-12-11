import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const css = readFileSync(new URL('../../src/webview/main.css', import.meta.url), 'utf8')
const rule = (selector: string): string => {
  const start = css.indexOf(selector + ' {')
  return start < 0 ? '' : css.slice(start, css.indexOf('}', start))
}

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
    expect(rule('.vsidian-git-gutter')).toMatch(/\bwidth: 0/)
    expect(rule('.vsidian-git-gutter')).toContain('overflow: visible')
    expect(rule('.vsidian-git-gutter .cm-gutterElement')).toContain('position: relative')
    expect(rule('.vsidian-git-gutter-marker')).toContain('position: absolute')
    expect(rule('.vsidian-git-gutter-marker')).toContain('var(--vsidian-content-padding-inline)')
    expect(rule('.cm-lineNumbers ~ .vsidian-git-gutter .vsidian-git-gutter-marker')).toContain('var(--vsidian-ln-gap)')
  })

  it('斜纹、空心描边与悬停过渡不会把旧宿主的 staged 误画成实心', () => {
    expect(rule('.vsidian-git-gutter-bar[data-layer="staged"]')).toContain('repeating-linear-gradient(-45deg')
    expect(rule('.vsidian-git-gutter-deletion[data-layer="staged"] polygon')).toContain('fill: none')
    expect(rule('.vsidian-git-gutter-deletion[data-layer="staged"] polygon')).toContain('stroke: currentColor')
    expect(rule('.vsidian-git-gutter-bar')).toContain('transition: width')
    expect(rule('.vsidian-git-gutter-deletion')).toContain('transition: transform')
  })
})
