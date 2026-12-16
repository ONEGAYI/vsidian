// Markdown 内部相对链接完整性契约：
// 1. 纯函数自证：提取相对链接、跳过代码块/行内代码/外链/页内锚点、拦截断链；
// 2. 仓库实扫：全部受控 Markdown 文档零断链。
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
// @ts-expect-error ESM 工具脚本无独立声明文件
import { checkDocsLinks, listTrackedMarkdownFiles, scanMarkdownRelativeLinks } from '../../scripts/checkDocsLinks.mjs'

const REPO_ROOT = path.resolve(process.cwd())

describe('Markdown 相对链接检查器自证', () => {
  it('跳过围栏代码块、行内代码、HTML 注释、外部链接与纯锚点，仅提取真实相对路径', () => {
    const sample = [
      '# 标题',
      '',
      '见 [有效文档](./ok.md#sec) 与 ![配图](assets/a.png "说明")。',
      '外部 [官网](https://example.com) 与 [锚点](#标题) 与行内示例 `![](missing-inline.png)` 不算。',
      '<!-- [注释里的](missing-comment.md) -->',
      '```md',
      '![代码块示例](missing-fence.png)',
      '```',
      '真断链：[坏链接](../gone.md#L10)',
    ].join('\n')
    const links = scanMarkdownRelativeLinks(sample)
    expect(links).toEqual([
      { line: 3, raw: './ok.md#sec', target: './ok.md' },
      { line: 3, raw: 'assets/a.png "说明"', target: 'assets/a.png' },
      { line: 9, raw: '../gone.md#L10', target: '../gone.md' },
    ])
  })

  it('在临时目录中放行存在目标并精准拦截缺失目标', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'vsidian-doclinks-'))
    try {
      mkdirSync(path.join(dir, 'docs'), { recursive: true })
      writeFileSync(path.join(dir, 'docs/target.md'), '# ok\n', 'utf8')
      writeFileSync(
        path.join(dir, 'docs/index.md'),
        '好链接：[ok](target.md#h1)\n坏链接：[bad](missing.md)\n',
        'utf8',
      )
      const res = checkDocsLinks(dir, ['docs/index.md'])
      expect(res.ok).toBe(false)
      expect(res.broken).toEqual([
        { file: 'docs/index.md', line: 2, target: 'missing.md', raw: 'missing.md' },
      ])
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})

describe('仓库受控文档零断链', () => {
  it('全部受控 Markdown 文档的相对链接均指向真实存在的文件', () => {
    const files = listTrackedMarkdownFiles(REPO_ROOT)
    expect(files.length).toBeGreaterThan(0)
    const res = checkDocsLinks(REPO_ROOT, files)
    expect(
      res.broken.map((b: { file: string; line: number; target: string }) => `${b.file}:${b.line} -> ${b.target}`),
      '存在失效的相对 Markdown 链接，请修复或用反引号包裹语法示例',
    ).toEqual([])
  })
})
