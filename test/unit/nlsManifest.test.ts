// manifest NLS 契约测试（#97）：package.nls.json / package.nls.zh-cn.json 由
// scripts/genNls.mjs 从字典生成，JSON 不手写。本文件钉住四层契约：
// - 两份 nls 文件键集一致（zh-cn 与 en 同键集）
// - package.json 中全部 %key% 引用的键在两份 nls 中存在（引用完备）
// - nls 键集与 package.json 引用集相等（无多余键——删命令后 nls 不得残留）
// - 生成幂等：`node scripts/genNls.mjs --check` 退出码 0（生成产物与提交
//   产物逐字节一致，字典是唯一事实源）
// 另钉映射语义：工具条 24 条命令的 nls 引用键 = FORMAT_OPERATIONS 的
// titleKey（防止 format.* / command.* 双轨）。
import { readFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import path from 'node:path'
import { describe, it, expect } from 'vitest'
import { FORMAT_OPERATIONS } from '../../src/shared/formatOperations'
import { syncNlsOutputs } from '../../scripts/genNls.mjs'

const REPO_ROOT = path.resolve(process.cwd())
const NLS_EN_PATH = path.join(REPO_ROOT, 'package.nls.json')
const NLS_ZH_PATH = path.join(REPO_ROOT, 'package.nls.zh-cn.json')
const PKG_PATH = path.join(REPO_ROOT, 'package.json')

const nlsEn: Record<string, string> = JSON.parse(readFileSync(NLS_EN_PATH, 'utf8'))
const nlsZh: Record<string, string> = JSON.parse(readFileSync(NLS_ZH_PATH, 'utf8'))
// package.json 以原文读取（引用扫描按文本形态，不靠字段枚举——covers
// 根 displayName/description、contributes 各处未来新增的 %key% 位置）
const pkgRaw = readFileSync(PKG_PATH, 'utf8')
const pkg = JSON.parse(pkgRaw)

/** package.json 原文中的全部 %key% 引用（按出现顺序，去重前） */
function collectNlsReferences(text: string): string[] {
  return [...text.matchAll(/%([a-zA-Z0-9][a-zA-Z0-9.]*)%/g)].map((m) => m[1]!)
}

const references = [...new Set(collectNlsReferences(pkgRaw))]

describe('manifest NLS：两份 nls 文件键集契约', () => {
  it('en 与 zh-cn 键集一致', () => {
    expect([...Object.keys(nlsZh)].sort()).toEqual([...Object.keys(nlsEn)].sort())
  })

  it('全部词条值为非空字符串', () => {
    for (const [file, dict] of [['package.nls.json', nlsEn], ['package.nls.zh-cn.json', nlsZh]] as const) {
      for (const [key, value] of Object.entries(dict)) {
        expect(typeof value, `${file} 值须为字符串：${key}`).toBe('string')
        expect((value as string).length, `${file} 值不得为空：${key}`).toBeGreaterThan(0)
      }
    }
  })
})

describe('manifest NLS：package.json 引用契约', () => {
 it('全部命令 title 为 %key% 引用（全量覆盖，无硬编码）', () => {
    const commands: { command: string; title: string }[] = pkg.contributes.commands
    // 命令清单基线（#97 工单口径 + #105 高亮 + #106 分割线 + #128 片段刷新 + #131 片段暂停/恢复
    // + #132 样式参考 + #145 导出样式参考 JSON + #139 HTML 注释 + #141 双态切换 + #162 复制块链接
    // + #197 反链/出链面板开关 + #198 索引维护重建/清理 + #208 刷新嵌入资源 + #221 预览当前链接
    // + #236 查找替换三命令 + #237 上下添加光标两条 + #239 词级移动四命令 + #238 选下一处相同词四命令
    // + #281 切换引用内部模式 + P2-10/#287 引用 Live 操作五条（保存目标/显式关闭/冲突三项——显式关闭
    // 与 P2-05/#282 确认链路统一为同一操作 embedClose）+ #314 粘贴两条（clipboard.paste/pastePlain）
    // + #318 搜索定位恢复 + #339 PDF 缩放三命令（放大/缩小/适合宽度）
    // + #413 标题折叠五命令（折叠/展开/切换/全部折叠/全部展开）
    // + #437 表格簇七命令（删除表格/选择行/列/整表/复制 Markdown/移除引用块/增一层引用）
    // + #438 图形块场景簇四命令（弹窗预览/导出 SVG/导出 PNG/复制源码）
    // + #439 链接场景三命令（打开链接/复制链接地址/复制显示文字）
    // + T01/#621 PDF 导出一命令（当前文档导出模态）+ T03/#623 选区导出
    //  一命令 + T04/#624 批量导出一命令（批量清单模态）+ T06/#626 合并导出
    //  一命令（合并清单模态——T06 落地时漏同步本计数，110 为既有基线）
    // + #638 跳转到行 + #655 切换当前 callout 折叠（Callout T04）
    // + #656 Callout 源文操作两命令（插入/转换、修改当前类型——Callout T05）
    // + VSCode 编辑器操作六命令（按行滚动上下 / 上下插入空行 / 上下移动当前行）
    // + #330 左侧文件栏开关一命令 + 通用 Markdown 导出三命令 + 切换预览地图一命令
    // + #805 图形复制两命令（复制图片 / 复制 SVG 源码）
    // + #820 左侧栏两命令（显示文件 / 显示源代码管理）
    // + #824 脚注两命令（插入脚注 / 删除脚注和引用）
    // + #869 唤起输入联想 + #872 切换到下一个输入联想 + 上一/下一筛选标签两命令
    //  ——新增/删减命令须同步本断言）
    expect(commands.length).toBe(135)
    for (const key of ['filterNext', 'filterPrevious']) {
      expect(commands.find(c => c.command === `onegayi.vsidian.suggestions.${key}`)?.title)
        .toBe(`%command.suggestions.${key}.title%`)
    }
    const literal = commands.filter((c) => !/^%.+%$/.test(c.title))
    expect(
      literal.map((c) => `${c.command}: ${c.title}`),
      '存在未 %key% 化的命令 title',
    ).toEqual([])
  })

  it('package.json 引用的 nls 键全部存在于两份 nls 文件', () => {
    expect(references.length, 'package.json 应至少引用 displayName/description 与命令 title').toBeGreaterThan(2)
    const missing = references.filter((key) => !(key in nlsEn) || !(key in nlsZh))
    expect(missing, `nls 文件缺键：${missing.join(', ')}`).toEqual([])
  })

  it('nls 键集与 package.json 引用集相等（无多余键，删命令后不得残留）', () => {
    const refSet = [...references].sort()
    expect([...Object.keys(nlsEn)].sort()).toEqual(refSet)
    expect([...Object.keys(nlsZh)].sort()).toEqual(refSet)
  })

  it('根 displayName/description 与 customEditors displayName 均 %key% 引用', () => {
    expect(pkg.displayName).toMatch(/^%.+%$/)
    expect(pkg.description).toMatch(/^%.+%$/)
    for (const editor of pkg.contributes.customEditors) {
      expect(editor.displayName).toMatch(/^%.+%$/)
    }
  })
})

describe('manifest NLS：command → 字典键映射语义', () => {
  it('工具条 24 条命令的引用键 = FORMAT_OPERATIONS 的 titleKey（单一事实源，无双轨）', () => {
    const byCommand = new Map<string, string>(
      (pkg.contributes.commands as { command: string; title: string }[]).map((c) => [c.command, c.title]),
    )
    expect(FORMAT_OPERATIONS.length).toBe(24)
    for (const op of FORMAT_OPERATIONS) {
      expect(byCommand.get(op.command), `package.json 缺命令 ${op.command}`).toBeDefined()
      expect(byCommand.get(op.command)).toBe(`%${op.titleKey}%`)
    }
  })

  it('非工具条命令的引用键按 command id 推导（command.<去前缀>.title）', () => {
    const formatCommands = new Set<string>(FORMAT_OPERATIONS.map((op) => op.command))
    for (const c of pkg.contributes.commands as { command: string; title: string }[]) {
      if (formatCommands.has(c.command)) continue
      const derived = `command.${c.command.replace(/^onegayi\.vsidian\./, '')}.title`
      expect(c.title, `${c.command} 的引用键应按 id 推导为 %${derived}%`).toBe(`%${derived}%`)
    }
  })
})

describe('manifest NLS：生成幂等（字典是唯一事实源）', () => {
  it('genNls --check 退出码 0（生成内容与提交产物一致；行尾经规范化以兼容 autocrlf 检出）', () => {
    const run = spawnSync(process.execPath, ['scripts/genNls.mjs', '--check'], {
      cwd: REPO_ROOT,
      encoding: 'utf8',
      timeout: 60_000,
    })
    expect(
      run.status,
      `genNls --check 应通过（字典改动后须重跑 npm run gen:nls 并提交产物）；输出：${run.stdout}${run.stderr}`,
    ).toBe(0)
  })
})

// v0.5.0 发布实证：Windows autocrlf=true 检出为 CRLF，生成脚本无条件回写 LF
// 使 git status 误标改动、卡住 release.mjs 脏工作树检查。此处钉住修复语义：
// 内容（行尾规范化后）不变 → 不写盘；真实差异 → 只写差异文件。
describe('manifest NLS：幂等写盘（autocrlf 检出不得被回写弄脏）', () => {
  type Io = { readFileSync: (p: string) => string; writeFileSync: (p: string, c: string) => void }

  function memoryIo(files: Record<string, string>): Io & { writes: [string, string][] } {
    const writes: [string, string][] = []
    return {
      readFileSync: (p) => {
        const hit = files[p]
        if (hit === undefined) throw new Error(`ENOENT: ${p}`)
        return hit
      },
      writeFileSync: (p, c) => {
        files[p] = c
        writes.push([p, c])
      },
      writes,
    } as Io & { writes: [string, string][] }
  }

  const outputs = (en: string, zh: string) => [
    ['package.nls.json', en],
    ['package.nls.zh-cn.json', zh],
  ] as [string, string][]

  it('CRLF 检出且内容一致：changed 为空且 write 模式零写盘', () => {
    const gen = outputs('{\n  "a": "1"\n}\n', '{\n  "a": "一"\n}\n')
    const io = memoryIo({
      [path.join('R', 'package.nls.json')]: gen[0][1].replace(/\n/g, '\r\n'),
      [path.join('R', 'package.nls.zh-cn.json')]: gen[1][1].replace(/\n/g, '\r\n'),
    })
    const changed = syncNlsOutputs('R', gen, io, { write: true })
    expect(changed).toEqual([])
    expect(io.writes, '内容不变不得写盘（autocrlf 检出会被 stat 触碰误标改动）').toEqual([])
  })

  it('真实差异：changed 列出差异文件且 write 模式只写差异项（LF 落盘）', () => {
    const gen = outputs('{\n  "a": "1"\n}\n', '{\n  "a": "一"\n}\n')
    const io = memoryIo({
      [path.join('R', 'package.nls.json')]: '{\r\n  "a": "旧"\r\n}\r\n', // CRLF + 内容也不同
      [path.join('R', 'package.nls.zh-cn.json')]: gen[1][1].replace(/\n/g, '\r\n'), // 仅 CRLF，语义一致
    })
    const changed = syncNlsOutputs('R', gen, io, { write: true })
    expect(changed).toEqual(['package.nls.json'])
    expect(io.writes.length).toBe(1)
    expect(io.writes[0]![0]).toBe(path.join('R', 'package.nls.json'))
    expect(io.writes[0]![1]).toBe(gen[0][1])
  })

  it('文件缺失：视为 changed 并在 write 模式下补写', () => {
    const gen = outputs('{\n  "a": "1"\n}\n', '{\n  "a": "一"\n}\n')
    const io = memoryIo({})
    const changed = syncNlsOutputs('R', gen, io, { write: true })
    expect(changed).toEqual(['package.nls.json', 'package.nls.zh-cn.json'])
    expect(io.writes.length).toBe(2)
  })

  it('check 模式（write: false）：只报告不落盘', () => {
    const gen = outputs('{\n  "a": "1"\n}\n', '{\n  "a": "一"\n}\n')
    const io = memoryIo({})
    const changed = syncNlsOutputs('R', gen, io, { write: false })
    expect(changed).toEqual(['package.nls.json', 'package.nls.zh-cn.json'])
    expect(io.writes).toEqual([])
  })
})
