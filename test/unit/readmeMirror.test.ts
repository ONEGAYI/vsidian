// README 双语镜像契约：
// 1. README.md 与 README.en.md 文首互指必须使用 GitHub 绝对 URL（相对链接在 Marketplace 页面会失效）；
// 2. 两份 README 不使用相对链接互相指向；
// 3. 二级标题（## ）数量保持同步，防双语文档结构漂移。
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

const REPO_ROOT = path.resolve(process.cwd())
const ZH_PATH = path.join(REPO_ROOT, 'README.md')
const EN_PATH = path.join(REPO_ROOT, 'README.en.md')

const ABS_EN_URL = 'https://github.com/ONEGAYI/vsidian/blob/main/README.en.md'
const ABS_ZH_URL = 'https://github.com/ONEGAYI/vsidian/blob/main/README.md'

function countH2Headings(markdown: string): number {
  const lines = markdown.replace(/\r\n/g, '\n').split('\n')
  let inFence = false
  let count = 0
  for (const line of lines) {
    if (/^\s*```/.test(line)) {
      inFence = !inFence
      continue
    }
    if (!inFence && /^## /.test(line)) count++
  }
  return count
}

describe('README 双语镜像契约', () => {
  const zh = readFileSync(ZH_PATH, 'utf8')
  const en = readFileSync(EN_PATH, 'utf8')

  it('README.md 与 README.en.md 文首以绝对 GitHub URL 互指且无相对互链', () => {
    const zhHead = zh.split(/\r?\n/).slice(0, 25).join('\n')
    const enHead = en.split(/\r?\n/).slice(0, 25).join('\n')
    expect(zhHead, 'README.md 文首须以绝对 URL 指向 README.en.md').toContain(`(${ABS_EN_URL})`)
    expect(enHead, 'README.en.md 文首须以绝对 URL 指向 README.md').toContain(`(${ABS_ZH_URL})`)
    expect(zh, 'README.md 禁止使用相对链接指向 README.en.md').not.toMatch(/\]\(\.?\/?README\.en\.md(?:[#)])/)
    expect(en, 'README.en.md 禁止使用相对链接指向 README.md').not.toMatch(/\]\(\.?\/?README\.md(?:[#)])/)
  })

  it('两份 README 的二级章节（## ）数量一致', () => {
    const zhCount = countH2Headings(zh)
    const enCount = countH2Headings(en)
    expect(zhCount).toBeGreaterThan(0)
    expect(enCount, `中英文 README 二级章节数不一致（zh=${zhCount}, en=${enCount}）`).toBe(zhCount)
  })
})
