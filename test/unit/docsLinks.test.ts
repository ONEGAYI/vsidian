// Markdown 内部相对链接完整性契约：
// 1. 纯函数自证：提取相对链接、跳过代码块/行内代码/外链/页内锚点、拦截断链；
// 2. 仓库实扫：全部受控 Markdown 文档零断链。
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
// @ts-expect-error ESM 工具脚本无独立声明文件
import { checkDocsLinks, isCheckedMarkdownPath, listTrackedMarkdownFiles, scanMarkdownRelativeLinks } from '../../scripts/checkDocsLinks.mjs'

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

  it('支持引用式链接定义（含折行、尖括号与成对括号）与含成对括号的内联文件名', () => {
    const sample = [
      '内联成对括号：[Usage](./guide(zh).md) 与 [带标题](./a(1)(2).md "说明 (中文)") 与 [尖括号](<./file (1).md#sec>)',
      '引用使用：[Usage][manual] / [OK][ok-ref] / [Ext][ext-ref] / [Multi][multi-ref]',
      '',
      '[manual]: ./removed.md',
      '[ok-ref]: ./guide(zh).md "中文指南"',
      '[ext-ref]: https://example.com/a(b)',
      '[multi-ref]:',
      '  <./sub/dir (v2)/doc.md#top>',
      '[^footnote]: 普通脚注说明不应误判',
      '转义样本：\\[非链接](./should-ignore.md) 与嵌套图链 [![图标](./img(1).png)](./guide(zh).md)',
    ].join('\n')
    const links = scanMarkdownRelativeLinks(sample)
    expect(links).toEqual([
      { line: 1, raw: './guide(zh).md', target: './guide(zh).md' },
      { line: 1, raw: './a(1)(2).md "说明 (中文)"', target: './a(1)(2).md' },
      { line: 1, raw: '<./file (1).md#sec>', target: './file (1).md' },
      { line: 4, raw: './removed.md', target: './removed.md' },
      { line: 5, raw: './guide(zh).md "中文指南"', target: './guide(zh).md' },
      { line: 8, raw: '<./sub/dir (v2)/doc.md#top>', target: './sub/dir (v2)/doc.md' },
      { line: 10, raw: './img(1).png', target: './img(1).png' },
      { line: 10, raw: './guide(zh).md', target: './guide(zh).md' },
    ])
  })

  it('在临时目录中拦截引用式断链，并放行真实存在的含成对括号文件名', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'vsidian-doclinks-ref-'))
    try {
      writeFileSync(path.join(dir, 'guide(zh).md'), '# 中文指南\n', 'utf8')
      writeFileSync(
        path.join(dir, 'README.md'),
        [
          '有效内联：[Usage](./guide(zh).md)',
          '有效引用：[Manual][valid]',
          '失效引用：[Broken][manual]',
          '',
          '[valid]: ./guide(zh).md',
          '[manual]: ./removed.md',
        ].join('\n'),
        'utf8',
      )
      const res = checkDocsLinks(dir, ['README.md'])
      expect(res.ok).toBe(false)
      expect(res.scannedLinks).toBe(3)
      expect(res.broken).toEqual([
        { file: 'README.md', line: 6, target: './removed.md', raw: './removed.md' },
      ])
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('遵循 CommonMark §4.7：段落续行中的 [label]: 不打断段落，空行/标题后的真实定义才校验', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'vsidian-doclinks-para-'))
    try {
      writeFileSync(path.join(dir, 'ok.md'), '# ok\n', 'utf8')
      // 1. 同一段落续行（无空行）：不是引用定义，不应误报断链
      writeFileSync(
        path.join(dir, 'paragraph.md'),
        [
          '这是一段普通正文，下一行紧跟着写示例语法：',
          '[manual]: ./removed.md',
          '',
          '    [indented]: ./removed.md',
        ].join('\n'),
        'utf8',
      )
      const okRes = checkDocsLinks(dir, ['paragraph.md'])
      expect(okRes.ok).toBe(true)
      expect(okRes.scannedLinks).toBe(0)
      expect(okRes.broken).toEqual([])

      // 2. 空行后与 ATX 标题后的连续引用定义：作为真实定义校验并精准报缺失项
      writeFileSync(
        path.join(dir, 'defs.md'),
        [
          '# 标题',
          '[head-def]: ./ok.md',
          '',
          '普通段落文字',
          '[in-para]: ./not-a-def.md',
          '',
          '[valid-def]: ./ok.md',
          '[broken-def]: ./removed.md',
        ].join('\n'),
        'utf8',
      )
      const defRes = checkDocsLinks(dir, ['defs.md'])
      expect(defRes.ok).toBe(false)
      expect(defRes.scannedLinks).toBe(3)
      expect(defRes.broken).toEqual([
        { file: 'defs.md', line: 8, target: './removed.md', raw: './removed.md' },
      ])
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})

describe('仓库受控文档零断链', () => {
  it('官方公开 skills/ 目录已纳入相对链接受控范围', () => {
    expect(isCheckedMarkdownPath('skills/vsidian-markdown/SKILL.md')).toBe(true)
    expect(isCheckedMarkdownPath('skills/vsidian-css/SKILL.md')).toBe(true)
  })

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
