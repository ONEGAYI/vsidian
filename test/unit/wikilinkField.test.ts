// 双链文件字段识别器单测（#376 T01；#378 T03 扩展阶段化识别与编辑计划）：
// 闭合空双链 [[]] / ![[]]、文件前缀输入、别名/锚点字段边界与残缺形态降级。
// 识别器是新增局部逻辑——既有完整渲染解析器（wikilink.ts）的命中集合不因
// 本模块扩大（对照断言）。T03 增补：锚点字段（# 标题 / #^ 块）阶段识别，
// 与 #／^／| 转阶段、Enter/Tab 确认的编辑计划纯函数矩阵。
import { describe, expect, it } from 'vitest'
import {
  findWikilinkFileField,
  findWikilinkTargetField,
  planWikilinkFieldEdit,
  type WikilinkTargetField,
} from '../../src/shared/wikilinkField'
import { parseWikilinkInner, scanEmbedsInLine, scanWikilinksInLine } from '../../src/shared/wikilink'

/** 便于断言：返回 {embed, openFrom, fieldFrom, fieldTo, closeFrom} 简写 */
const at = (line: string, col: number) => findWikilinkFileField(line, col)

describe('findWikilinkFileField（新建闭合空双链）', () => {
  it('[[]] 空字段命中，查询为空', () => {
    expect(at('[[]]', 2)).toEqual({ embed: false, openFrom: 0, fieldFrom: 2, fieldTo: 2, closeFrom: 2 })
  })

  it('![[]] 嵌入前缀命中，openFrom 含 !', () => {
    expect(at('![[]]', 3)).toEqual({ embed: true, openFrom: 0, fieldFrom: 3, fieldTo: 3, closeFrom: 3 })
  })

  it('行内前置文字不影响（openFrom/字段为行内偏移）', () => {
    expect(at('正文 [[]] 尾', 5)).toEqual({ embed: false, openFrom: 3, fieldFrom: 5, fieldTo: 5, closeFrom: 5 })
  })
})

describe('findWikilinkFileField（文件前缀输入与光标位置）', () => {
  it('目标中部光标：查询为光标左侧前缀', () => {
    // [[方案¦]] —— col = 4（'方案' 之后、]] 之前）
    expect(at('[[方案]]', 4)).toEqual({ embed: false, openFrom: 0, fieldFrom: 2, fieldTo: 4, closeFrom: 4 })
  })

  it('目标中部编辑已有别名链接：[[A¦a|B]] 命中且 fieldTo 在 | 前', () => {
    // col = 3（A 之后）：fieldTo = 首个 | 的位置 4
    expect(at('[[Aa|B]]', 3)).toEqual({ embed: false, openFrom: 0, fieldFrom: 2, fieldTo: 4, closeFrom: 6 })
  })

  it('显示文字区不命中（[[Aa|B¦]]）', () => {
    expect(at('[[Aa|B]]', 7)).toBeNull()
  })

  it('别名分隔符左侧光标（[[Aa¦|B]]）命中', () => {
    expect(at('[[Aa|B]]', 4)).toEqual({ embed: false, openFrom: 0, fieldFrom: 2, fieldTo: 4, closeFrom: 6 })
    // 分隔符右侧（显示区）不命中
    expect(at('[[Aa|B]]', 5)).toBeNull()
  })

  it('空字段键入 # 后不命中（锚点字段归后续票）', () => {
    expect(at('[[#]]', 3)).toBeNull()
  })

  it('标题字段中部不命中（[[Aa#标¦题]]）', () => {
    expect(at('[[Aa#标题]]', 6)).toBeNull()
  })

  it('嵌入前缀输入中部命中（![[]] 内键入）', () => {
    expect(at('![[方案]]', 5)).toEqual({ embed: true, openFrom: 0, fieldFrom: 3, fieldTo: 5, closeFrom: 5 })
  })

  it('闭合之后光标不命中（[[Aa]]¦）', () => {
    expect(at('[[Aa]]', 6)).toBeNull()
  })

  it('同一行第二处围栏独立命中', () => {
    // [[a]] [[b¦]] —— 光标在第二处闭围栏前（col=9）
    expect(at('[[a]] [[b]]', 9)).toEqual({ embed: false, openFrom: 6, fieldFrom: 8, fieldTo: 9, closeFrom: 9 })
    // 光标在第一处同样命中第一处
    expect(at('[[a]] [[b]]', 3)).toEqual({ embed: false, openFrom: 0, fieldFrom: 2, fieldTo: 3, closeFrom: 3 })
    // 落在闭围栏中间（两 ] 之间）不命中
    expect(at('[[a]] [[b]]', 10)).toBeNull()
  })
})

describe('findWikilinkFileField（残缺形态降级）', () => {
  it('未闭合（[[Aa）不命中', () => {
    expect(at('[[Aa', 4)).toBeNull()
  })

  it('三连括号（[[[¦]]）不命中', () => {
    expect(at('[[[]]', 3)).toBeNull()
  })

  it('内部残缺方括号（[[a[b]]）不命中', () => {
    expect(at('[[a[b]]', 7)).toBeNull()
  })

  it('围栏外光标不命中', () => {
    expect(at('正文', 2)).toBeNull()
    expect(at('[[a]] [[b]]', 5)).toBeNull()
  })

  it('!![[ 与 [![[ 前置守卫不命中', () => {
    expect(at('!![[]]', 5)).toBeNull()
    expect(at('[![[]]', 6)).toBeNull()
  })

  it('越界 col 返回 null（防御）', () => {
    expect(at('[[a]]', -1)).toBeNull()
    expect(at('[[a]]', 7)).toBeNull()
  })
})

describe('识别器不放宽既有完整渲染解析器', () => {
  it('识别器命中的空字段在渲染解析器中仍非法（parseWikilinkInner null）', () => {
    expect(at('[[]]', 2)).not.toBeNull()
    expect(parseWikilinkInner('')).toBeNull()
  })

  it('识别器命中的显示文字区在渲染解析器中仍合法（互为补充不互改）', () => {
    expect(parseWikilinkInner('方案|显示')).not.toBeNull()
    expect(at('[[方案|显示]]', 7)).toBeNull() // 显示区不触发联想
  })

  it('既有扫描器命中集合不变（双链/嵌入互斥照旧）', () => {
    const line = '[[a]] ![[b.png]]'
    expect(scanWikilinksInLine(line)).toHaveLength(1)
    expect(scanEmbedsInLine(line)).toHaveLength(1)
  })
})

// ---- #378 T03：阶段化目标字段识别（文件 / 标题锚点 / 块锚点）----

/** 简写：行内 col 处的阶段化识别 */
const target = (line: string, col: number) => findWikilinkTargetField(line, col)

describe('findWikilinkTargetField（锚点字段阶段识别）', () => {
  it('空锚点 # 后光标为标题阶段', () => {
    expect(target('[[#]]', 3)).toMatchObject({
      stage: 'heading', embed: false, openFrom: 0, innerFrom: 2,
      hashAt: 2, anchorFrom: 3, anchorTo: 3, pipeAt: -1, closeFrom: 3,
    })
  })

  it('空锚点 #^ 后光标为块阶段；# 与 ^ 之间仍是标题阶段', () => {
    expect(target('[[#^]]', 4)).toMatchObject({ stage: 'block', hashAt: 2, anchorFrom: 4 })
    expect(target('[[#^]]', 3)).toMatchObject({ stage: 'heading', hashAt: 2, anchorFrom: 3 })
  })

  it('块 ID 中部光标仍是块阶段', () => {
    expect(target('[[#^abc]]', 7)).toMatchObject({ stage: 'block' })
  })

  it('标题字段中部与字段末端（| 左边界）均为标题阶段', () => {
    expect(target('[[A#H|B]]', 4)).toMatchObject({ stage: 'heading', hashAt: 3, anchorFrom: 4, anchorTo: 5, pipeAt: 5 })
    expect(target('[[A#H|B]]', 5)).toMatchObject({ stage: 'heading' })
  })

  it('标题字段内无 |：anchorTo 落在闭围栏前', () => {
    expect(target('[[A#H]]', 5)).toMatchObject({ stage: 'heading', anchorTo: 5, pipeAt: -1, closeFrom: 5 })
  })

  it('带方括号的标题可重新编辑，替换到最后一个下标右括号，不留下多余的 ]', () => {
    const line = '[[A#[fixed] 数据[0]]]'
    const col = line.indexOf('fixed')
    const field = target(line, col)!
    expect(field).toMatchObject({ stage: 'heading', anchorTo: line.length - 2, closeFrom: line.length - 2 })
    expect(target(line, line.length - 2)).toEqual(field)
    expect(target(line, line.length - 1)).toBeNull()
    const plan = planWikilinkFieldEdit(field, 'confirm', col, null, { heading: '[TODO]', alias: 'A' })
    expect(applyPlan(line, plan!)).toBe('[[A#[TODO]¦|A]]')
  })

  it('已有锚点标记时光标在 # 左边界（含）之前仍是文件阶段', () => {
    expect(target('[[A#H]]', 3)).toMatchObject({ stage: 'file', fileTo: 3, hashAt: 3 })
    expect(target('[[A#H|B]]', 2)).toMatchObject({ stage: 'file', fileTo: 3 })
  })

  it('显示文字区（| 右侧）与 | 后的 # 均不命中', () => {
    expect(target('[[A|B]]', 6)).toBeNull()
    expect(target('[[A|B#C]]', 7)).toBeNull()
  })

  it('锚点内第二个 # 属标题文字（首个 # 为标记），嵌入前缀同构', () => {
    expect(target('[[A#B#C]]', 7)).toMatchObject({ stage: 'heading', hashAt: 3 })
    expect(target('![[A#^i]]', 7)).toMatchObject({ stage: 'block', embed: true, openFrom: 0, innerFrom: 3 })
  })

  it('残缺与未闭合沿用 T01 守卫（锚点字段同样不命中）', () => {
    expect(target('[[A#', 4)).toBeNull()
    expect(target('[[A#[b]]', 6)).toBeNull()
    expect(target('[[A#H]]', 6)).toBeNull() // 闭合之后
  })
})

// ---- #378 T03：转阶段与确认编辑计划（行内坐标；¦ 表示光标）----

const FANGAN = { insertPath: '../资料/方案.md', alias: '方案' }

/** 便于断言：把计划应用到行文本并给出新光标位置（¦ 标记） */
function applyPlan(line: string, plan: { changes: Array<{ from: number; to: number; insert: string }>; cursorTo: number }): string {
  let text = line
  for (const change of [...plan.changes].sort((a, b) => b.from - a.from)) {
    text = text.slice(0, change.from) + change.insert + text.slice(change.to)
  }
  return `${text.slice(0, plan.cursorTo)}¦${text.slice(plan.cursorTo)}`
}

/** 从行文本与光标取识别结果（计划矩阵输入同源单一事实源） */
function fieldOf(line: string, col: number): WikilinkTargetField {
  const field = findWikilinkTargetField(line, col)
  if (!field) {
    throw new Error(`识别失败: ${line}@${col}`)
  }
  return field
}

describe('planWikilinkFieldEdit：Enter/Tab 确认（文件字段整体替换）', () => {
  it('[[A¦a|B]]：替换完整 Aa、原样保留 B、光标在分隔符前', () => {
    const line = '[[Aa|B]]'
    const plan = planWikilinkFieldEdit(fieldOf(line, 3), 'confirm', 3, FANGAN)
    expect(applyPlan(line, plan!)).toBe('[[../资料/方案.md¦|B]]')
    expect(plan!.nextStage).toBeNull()
  })

  it('[[A¦#H]]：锚点保留在 | 前，无分隔符补默认别名，光标在锚点末尾', () => {
    const line = '[[A#H]]'
    const plan = planWikilinkFieldEdit(fieldOf(line, 3), 'confirm', 3, FANGAN)
    expect(applyPlan(line, plan!)).toBe('[[../资料/方案.md#H¦|方案]]')
  })

  it('[[A#^id|B¦]] 目标侧光标位（#^id|B 之前）：已有别名不覆盖、块锚点保留', () => {
    const line = '[[A#^id|B]]'
    const plan = planWikilinkFieldEdit(fieldOf(line, 3), 'confirm', 3, FANGAN)
    expect(applyPlan(line, plan!)).toBe('[[../资料/方案.md#^id¦|B]]')
  })

  it('[[A¦]]：无锚点无分隔符——插入相对路径|默认别名，光标在 | 前（T01 兼容）', () => {
    const line = '[[A]]'
    const plan = planWikilinkFieldEdit(fieldOf(line, 3), 'confirm', 3, FANGAN)
    expect(applyPlan(line, plan!)).toBe('[[../资料/方案.md¦|方案]]')
  })

  it('confirm 文件阶段缺高亮返回 null；标题/块阶段缺标题候选返回 null（占位不可确认）', () => {
    expect(planWikilinkFieldEdit(fieldOf('[[A]]', 3), 'confirm', 3, null)).toBeNull()
    expect(planWikilinkFieldEdit(fieldOf('[[A#H]]', 5), 'confirm', 5, FANGAN)).toBeNull()
    expect(planWikilinkFieldEdit(fieldOf('[[A#^id]]', 7), 'confirm', 7, FANGAN)).toBeNull()
  })
})

describe('planWikilinkFieldEdit：# 转标题阶段', () => {
  it('有高亮：补全文件并加 #，光标在 # 后', () => {
    const line = '[[方]]'
    const plan = planWikilinkFieldEdit(fieldOf(line, 3), '#', 3, FANGAN)
    expect(applyPlan(line, plan!)).toBe('[[../资料/方案.md#¦]]')
    expect(plan!.nextStage).toBe('heading')
  })

  it('无高亮：不补文件名，保留原输入加 #（空目标占位）', () => {
    const line = '[[方]]'
    const plan = planWikilinkFieldEdit(fieldOf(line, 3), '#', 3, null)
    expect(applyPlan(line, plan!)).toBe('[[方#¦]]')
    expect(plan!.nextStage).toBe('heading')
  })

  it('光标在目标中部且无高亮：# 原位插入，光标右侧文字保留', () => {
    // [[A¦a]]：col=3 在 A 与 a 之间（2026-10-26 位置语义：中部=手动编辑）
    const line = '[[Aa]]'
    const plan = planWikilinkFieldEdit(fieldOf(line, 3), '#', 3, null)
    expect(applyPlan(line, plan!)).toBe('[[A#¦a]]')
    expect(plan!.nextStage).toBe('heading')
  })

  it('光标在目标中部且有高亮：不消费高亮，# 原位插入', () => {
    const line = '[[Aa]]'
    const plan = planWikilinkFieldEdit(fieldOf(line, 3), '#', 3, FANGAN)
    expect(applyPlan(line, plan!)).toBe('[[A#¦a]]')
    expect(plan!.nextStage).toBe('heading')
  })

  it('光标在中部且已有锚点标记：维持复用，光标跳到锚点起点', () => {
    const line = '[[Aa#H]]'
    const plan = planWikilinkFieldEdit(fieldOf(line, 3), '#', 3, null)
    expect(applyPlan(line, plan!)).toBe('[[Aa#¦H]]')
  })

  it('光标在中部且已有 |：# 原位插入，显示文字保留', () => {
    const line = '[[Aa|B]]'
    const plan = planWikilinkFieldEdit(fieldOf(line, 3), '#', 3, null)
    expect(applyPlan(line, plan!)).toBe('[[A#¦a|B]]')
  })

  it('已有锚点标记：不重复插 #，光标跳到锚点起点', () => {
    const line = '[[A#H]]'
    const plan = planWikilinkFieldEdit(fieldOf(line, 3), '#', 3, null)
    expect(applyPlan(line, plan!)).toBe('[[A#¦H]]')
    const withItem = planWikilinkFieldEdit(fieldOf(line, 3), '#', 3, FANGAN)
    expect(applyPlan(line, withItem!)).toBe('[[../资料/方案.md#¦H]]')
  })

  it('已有 |：# 插在锚点位置（| 之前），显示文字保留', () => {
    const line = '[[A|B]]'
    const plan = planWikilinkFieldEdit(fieldOf(line, 3), '#', 3, null)
    expect(applyPlan(line, plan!)).toBe('[[A#¦|B]]')
  })

  it('非文件阶段按 # 返回 null（标题/块阶段落穿）', () => {
    expect(planWikilinkFieldEdit(fieldOf('[[A#H]]', 5), '#', 5, null)).toBeNull()
    expect(planWikilinkFieldEdit(fieldOf('[[A#^]]', 5), '#', 5, null)).toBeNull()
  })
})

describe('planWikilinkFieldEdit：^ 转块阶段', () => {
  it('文件阶段无 #：一次形成 #^ 语法，光标在 ^ 后', () => {
    const line = '[[Aa]]'
    const plan = planWikilinkFieldEdit(fieldOf(line, 4), '^', 4, null)
    expect(applyPlan(line, plan!)).toBe('[[Aa#^¦]]')
    expect(plan!.nextStage).toBe('block')
  })

  it('文件阶段有高亮：补全文件再形成 #^', () => {
    const line = '[[方]]'
    const plan = planWikilinkFieldEdit(fieldOf(line, 3), '^', 3, FANGAN)
    expect(applyPlan(line, plan!)).toBe('[[../资料/方案.md#^¦]]')
  })

  it('文件阶段已有锚点标记（光标在 # 前）：不重复补 #，只补 ^', () => {
    const line = '[[A#B]]'
    const plan = planWikilinkFieldEdit(fieldOf(line, 3), '^', 3, null)
    expect(applyPlan(line, plan!)).toBe('[[A#^¦B]]')
  })

  it.each([3, 4])('从已有 #^ 的文件段或标题起点按 ^ 复用整个标记（位置 %i）', col => {
    const line = '[[A#^old|手写]]'
    const plan = planWikilinkFieldEdit(fieldOf(line, col), '^', col, null)
    expect(applyPlan(line, plan!)).toBe('[[A#^¦old|手写]]')
    expect(plan!.nextStage).toBe('block')
  })

  it('标题阶段（空锚点）：光标处补 ^ 得 #^，光标在 ^ 后', () => {
    const line = '[[A#]]'
    const plan = planWikilinkFieldEdit(fieldOf(line, 4), '^', 4, null)
    expect(applyPlan(line, plan!)).toBe('[[A#^¦]]')
    expect(plan!.nextStage).toBe('block')
  })

  it('文件阶段光标中部：#^ 原位插入，光标右侧文字保留', () => {
    // [[A¦a]]：col=3 在 A 与 a 之间（2026-10-26 位置语义：中部=手动编辑）
    const line = '[[Aa]]'
    const plan = planWikilinkFieldEdit(fieldOf(line, 3), '^', 3, null)
    expect(applyPlan(line, plan!)).toBe('[[A#^¦a]]')
    expect(plan!.nextStage).toBe('block')
  })

  it('文件阶段光标中部且有高亮：不消费高亮，#^ 原位插入', () => {
    const line = '[[Aa]]'
    const plan = planWikilinkFieldEdit(fieldOf(line, 3), '^', 3, FANGAN)
    expect(applyPlan(line, plan!)).toBe('[[A#^¦a]]')
    expect(plan!.nextStage).toBe('block')
  })

  it('标题阶段锚点中部：^ 插在光标处（用户显式输入，保留两侧锚点文字）', () => {
    const line = '[[A#H]]'
    const plan = planWikilinkFieldEdit(fieldOf(line, 4), '^', 4, null)
    expect(applyPlan(line, plan!)).toBe('[[A#^¦H]]')
  })

  it('F9：nextStage 为插入后重识别的如实值——锚点起点成 #^ 形态转块，中部/尾部仍是标题', () => {
    // 锚点起点（# 紧后）：插入后 #^H 为块形态
    const atStart = planWikilinkFieldEdit(fieldOf('[[A#H]]', 4), '^', 4, null)
    expect(atStart!.nextStage).toBe('block')
    // 锚点中部（H 与 I 之间）：插入后 #H^I 首个 # 后并非 ^，重识别仍是标题
    const mid = planWikilinkFieldEdit(fieldOf('[[A#HI]]', 5), '^', 5, null)
    expect(mid!.changes).toEqual([{ from: 5, to: 5, insert: '^' }])
    expect(mid!.nextStage).toBe('heading')
    // 锚点尾部（闭围栏前）：#HI^ 重识别仍是标题
    const tail = planWikilinkFieldEdit(fieldOf('[[A#HI]]', 6), '^', 6, null)
    expect(tail!.nextStage).toBe('heading')
  })

  it('块阶段按 ^ 返回 null（不接管）', () => {
    expect(planWikilinkFieldEdit(fieldOf('[[A#^]]', 5), '^', 5, null)).toBeNull()
  })

  it('空目标按 ^：不写占位词，只形成可继续手写的空块字段', () => {
    const line = '[[]]'
    const plan = planWikilinkFieldEdit(fieldOf(line, 2), '^', 2, null)
    expect(applyPlan(line, plan!)).toBe('[[#^¦]]')
  })
})

describe('planWikilinkFieldEdit：| 进显示文字', () => {
  it('有高亮：补全目标后加 |，显示文字留空等待手动输入（新链接）', () => {
    // [[方案.md¦]]：col=7 在 ] 前
    const line = '[[方案.md]]'
    const plan = planWikilinkFieldEdit(fieldOf(line, 7), '|', 7, FANGAN)
    expect(applyPlan(line, plan!)).toBe('[[../资料/方案.md|¦]]')
    expect(plan!.nextStage).toBeNull()
  })

  it('无高亮：| 原位插入，光标右侧文字保留', () => {
    // [[A¦a]]：col=3 在 A 与 a 之间（2026-10-26 位置语义：中部=手动编辑，
    // 光标右侧文字自然成为显示文字）
    const line = '[[Aa]]'
    const plan = planWikilinkFieldEdit(fieldOf(line, 3), '|', 3, null)
    expect(applyPlan(line, plan!)).toBe('[[A|¦a]]')
  })

  it('有高亮且光标在中部：不消费高亮，| 原位插入', () => {
    const line = '[[Aa]]'
    const plan = planWikilinkFieldEdit(fieldOf(line, 3), '|', 3, FANGAN)
    expect(applyPlan(line, plan!)).toBe('[[A|¦a]]')
    expect(plan!.nextStage).toBeNull()
  })

  it('已有 |：不重复插入，光标跳到已有分隔符后（已有别名保留）', () => {
    const line = '[[Aa|B]]'
    const plan = planWikilinkFieldEdit(fieldOf(line, 4), '|', 4, null)
    expect(applyPlan(line, plan!)).toBe('[[Aa|¦B]]')
    expect(plan!.changes).toHaveLength(0)
    // 光标在字段末 + 高亮：确认候选并复用已有 |（末尾=确认语义）
    const endWithItem = planWikilinkFieldEdit(fieldOf(line, 4), '|', 4, FANGAN)
    expect(applyPlan(line, endWithItem!)).toBe('[[../资料/方案.md|¦B]]')
    // 光标在中部 + 高亮：不吃高亮（2026-10-26 位置语义），零编辑复用跳转
    const midWithItem = planWikilinkFieldEdit(fieldOf(line, 3), '|', 3, FANGAN)
    expect(applyPlan(line, midWithItem!)).toBe('[[Aa|¦B]]')
  })

  it('标题阶段按 |：无高亮保留锚点，| 在锚点区末（或复用已有 |）', () => {
    const line = '[[Aa#H]]'
    const plan = planWikilinkFieldEdit(fieldOf(line, 6), '|', 6, null)
    expect(applyPlan(line, plan!)).toBe('[[Aa#H|¦]]')
    const piped = planWikilinkFieldEdit(fieldOf('[[Aa#H|B]]', 6), '|', 6, null)
    expect(applyPlan('[[Aa#H|B]]', piped!)).toBe('[[Aa#H|¦B]]')
  })

  it('标题阶段锚点中部按 |：原位插入，光标右侧锚点文字保留', () => {
    // [[Aa#H¦I]]：col=6 在 H 与 I 之间
    const line = '[[Aa#HI]]'
    const plan = planWikilinkFieldEdit(fieldOf(line, 6), '|', 6, null)
    expect(applyPlan(line, plan!)).toBe('[[Aa#H|¦I]]')
  })

  it('块阶段按 |：同标题口径', () => {
    const line = '[[A#^id]]'
    const plan = planWikilinkFieldEdit(fieldOf(line, 7), '|', 7, null)
    expect(applyPlan(line, plan!)).toBe('[[A#^id|¦]]')
  })

  it('块阶段锚点中部按 |：原位插入，光标右侧块文字保留', () => {
    // [[A#^i¦d]]：col=6 在 i 与 d 之间
    const line = '[[A#^id]]'
    const plan = planWikilinkFieldEdit(fieldOf(line, 6), '|', 6, null)
    expect(applyPlan(line, plan!)).toBe('[[A#^i|¦d]]')
  })

  it('块阶段锚点中部且有高亮：不消费 blockId，| 原位插入', () => {
    const line = '[[A#^id]]'
    const plan = planWikilinkFieldEdit(fieldOf(line, 6), '|', 6, null, null, {
      blockId: 'keep01', alias: '方案',
    })
    expect(applyPlan(line, plan!)).toBe('[[A#^i|¦d]]')
    expect(plan!.nextStage).toBeNull()
  })

  it('pipeEscape 格内中部按 |：转义竖线写于光标处，右侧文字保留', () => {
    // [[A¦a]]：col=3 在 A 与 a 之间（格内 pipeWidth=2，写入 \| 不破网格）
    const line = '[[Aa]]'
    const plan = planWikilinkFieldEdit(escFieldOf(line, 3), '|', 3, null)
    expect(applyPlan(line, plan!)).toBe('[[A\\|¦a]]')
  })
})

// ---- #379 T04：标题阶段确认与竖线（标题候选产物 {heading, alias}）----

const YUSUAN = { heading: '预算', alias: '方案' }

describe('planWikilinkFieldEdit：标题阶段 Enter/Tab 确认（#379 T04）', () => {
  it('[[方案.md#预¦x]]：标题字段整体替换不留残留，无别名补文件名默认别名', () => {
    // col=9：锚点字段中部（'预' 与 'x' 之间）——确认替换整个标题字段，
    // 光标右侧的 'x' 不残留
    const line = '[[方案.md#预x]]'
    const plan = planWikilinkFieldEdit(fieldOf(line, 9), 'confirm', 9, null, YUSUAN)
    expect(applyPlan(line, plan!)).toBe('[[方案.md#预算¦|方案]]')
    expect(plan!.nextStage).toBeNull()
  })

  it('已有别名保留不用默认别名覆盖：[[方案.md#H¦|手写]]', () => {
    const line = '[[方案.md#H|手写]]'
    const plan = planWikilinkFieldEdit(fieldOf(line, 8), 'confirm', 8, null, YUSUAN)
    expect(applyPlan(line, plan!)).toBe('[[方案.md#预算¦|手写]]')
  })

  it('光标在标题字段首与字段尾同形态（替换区间是整个锚点字段）', () => {
    const head = planWikilinkFieldEdit(fieldOf('[[A#xy]]', 4), 'confirm', 4, null, YUSUAN)
    expect(applyPlan('[[A#xy]]', head!)).toBe('[[A#预算¦|方案]]')
    const tail = planWikilinkFieldEdit(fieldOf('[[A#xy]]', 6), 'confirm', 6, null, YUSUAN)
    expect(applyPlan('[[A#xy]]', tail!)).toBe('[[A#预算¦|方案]]')
  })

  it('缺标题候选返回 null（占位/无高亮不可确认，Enter/Tab 落穿）', () => {
    expect(planWikilinkFieldEdit(fieldOf('[[A#H]]', 5), 'confirm', 5, null, null)).toBeNull()
  })

  it('文件阶段带标题候选不消费（文件确认仍走文件产物）', () => {
    expect(planWikilinkFieldEdit(fieldOf('[[A]]', 3), 'confirm', 3, null, YUSUAN)).toBeNull()
  })
})

describe('planWikilinkFieldEdit：标题阶段 | 进显示文字（#379 T04）', () => {
  it('有真实高亮且光标在锚点末：接受标题并替换锚点字段（不留残留），| 落在锚点末、显示文字留空', () => {
    // col=10：锚点字段（预x）末、闭围栏前
    const line = '[[方案.md#预x]]'
    const plan = planWikilinkFieldEdit(fieldOf(line, 10), '|', 10, null, YUSUAN)
    expect(applyPlan(line, plan!)).toBe('[[方案.md#预算|¦]]')
    expect(plan!.nextStage).toBeNull()
  })

  it('有真实高亮但光标在锚点中部：不消费高亮，| 原位插入（2026-10-26 位置语义）', () => {
    // col=9：'预' 与 'x' 之间
    const line = '[[方案.md#预x]]'
    const plan = planWikilinkFieldEdit(fieldOf(line, 9), '|', 9, null, YUSUAN)
    expect(applyPlan(line, plan!)).toBe('[[方案.md#预|¦x]]')
    expect(plan!.nextStage).toBeNull()
  })

  it('无高亮保留原输入：| 落在锚点区末（沿用 T03 口径）', () => {
    // col=6：锚点字段（HI）末、闭围栏前
    const line = '[[A#HI]]'
    const plan = planWikilinkFieldEdit(fieldOf(line, 6), '|', 6, null, null)
    expect(applyPlan(line, plan!)).toBe('[[A#HI|¦]]')
  })

  it('已有 |：光标在锚点末接受标题后复用分隔符，已有别名保留、光标跳 | 后', () => {
    // col=9：锚点字段（H）末、已有 | 前
    const line = '[[方案.md#H|手写]]'
    const plan = planWikilinkFieldEdit(fieldOf(line, 9), '|', 9, null, YUSUAN)
    expect(applyPlan(line, plan!)).toBe('[[方案.md#预算|¦手写]]')
  })

  it('已有 | 且光标在锚点中部：不吃高亮，零编辑光标跳已有 | 后', () => {
    // col=8：# 与 H 之间（锚点首）
    const line = '[[方案.md#H|手写]]'
    const plan = planWikilinkFieldEdit(fieldOf(line, 8), '|', 8, null, YUSUAN)
    expect(applyPlan(line, plan!)).toBe('[[方案.md#H|¦手写]]')
    expect(plan!.changes).toHaveLength(0)
  })
})

// ---- 同文档锚点（省略文件名，2026-10-14 修复）：宿主对空文件目标按当前
// 文档枚举候选，alias 给空串——确认写回不补默认别名（`[[#标题]]` /
// `[[#^块ID]]` 直接成立，与 parseWikilinkInner 本文件锚点语义一致）----

const SELF_YUSUAN = { heading: '预算', alias: '' }

describe('planWikilinkFieldEdit：同文档锚点确认（空 alias 不补默认别名）', () => {
  it('[[#预x]] 标题确认：锚点字段整体替换且不插 |', () => {
    const line = '[[#预x]]'
    const plan = planWikilinkFieldEdit(fieldOf(line, 4), 'confirm', 4, null, SELF_YUSUAN)
    expect(applyPlan(line, plan!)).toBe('[[#预算¦]]')
    expect(plan!.nextStage).toBeNull()
  })

  it('[[#^id]] 块确认：块字段整体替换且不插 |', () => {
    const line = '[[#^id]]'
    const plan = planWikilinkFieldEdit(fieldOf(line, 6), 'confirm', 6, null, null, { blockId: 'abc-1', alias: '' })
    expect(applyPlan(line, plan!)).toBe('[[#^abc-1¦]]')
  })

  it('已有别名（用户手写）仍保留：[[#预x|手写]] 确认只换锚点', () => {
    const line = '[[#预x|手写]]'
    const plan = planWikilinkFieldEdit(fieldOf(line, 4), 'confirm', 4, null, SELF_YUSUAN)
    expect(applyPlan(line, plan!)).toBe('[[#预算¦|手写]]')
  })

  it('| 主动进显示文字不受空 alias 影响：锚点末接受标题后仍插 |（手动别名入口）', () => {
    // col=5：锚点字段（预x）末、闭围栏前
    const line = '[[#预x]]'
    const plan = planWikilinkFieldEdit(fieldOf(line, 5), '|', 5, null, SELF_YUSUAN)
    expect(applyPlan(line, plan!)).toBe('[[#预算|¦]]')
  })
})

// ---- #381 T06：表格格内 pipeEscape 形态（别名分隔符为转义序列，行文本
// 为格窗口内文本（调用侧窗口化）——识别 pipeAt 指向反斜杠、pipeWidth=2，
// 计划插入/复用按两字符序列，不写裸竖线破坏网格）----

const ESC_FANGAN = { insertPath: '../资料/方案.md', alias: '方案' }

/** pipeEscape 识别简写（#381 T06） */
const escTarget = (line: string, col: number) => findWikilinkTargetField(line, col, { pipeEscape: true })

/** pipeEscape 识别结果取计划输入（识别失败即抛错；#381 T06） */
function escFieldOf(line: string, col: number): WikilinkTargetField {
  const field = findWikilinkTargetField(line, col, { pipeEscape: true })
  if (!field) {
    throw new Error(`pipeEscape 识别失败: ${line}@${col}`)
  }
  return field
}

describe('findWikilinkTargetField（pipeEscape：表格格内转义竖线形态，#381 T06）', () => {
  it('目标区光标命中：pipeAt 指向转义反斜杠、pipeWidth=2', () => {
    // 源码 8 字符：[ [ A 反斜杠 | B ] ] —— col=3（A 后）
    expect(escTarget('[[A\\|B]]', 3)).toEqual({
      embed: false, openFrom: 0, innerFrom: 2, fileTo: 3, closeFrom: 6,
      hashAt: -1, anchorFrom: -1, anchorTo: -1, pipeAt: 3, pipeWidth: 2, stage: 'file',
    })
  })

  it('光标越过转义反斜杠（反斜杠与竖线之间）＝显示文字区，不命中', () => {
    expect(escTarget('[[A\\|B]]', 4)).toBeNull()
    expect(escTarget('[[A\\|B]]', 5)).toBeNull()
  })

  it('无转义管的空字段照常命中（pipeEscape 下 pipeWidth 恒 2——写入用转义形态）', () => {
    const field = escTarget('[[A]]', 3)
    expect(field?.stage).toBe('file')
    expect(field?.pipeAt).toBe(-1)
    expect(field?.pipeWidth).toBe(2)
  })

  it('锚点 + 转义别名：fileTo 在 # 前、目标区不受转义管影响', () => {
    // [[A#H 转义竖线 B]] —— col=5（H 后）
    const field = escTarget('[[A#H\\|B]]', 5)
    expect(field?.stage).toBe('heading')
    expect(field?.anchorFrom).toBe(4)
    expect(field?.anchorTo).toBe(5)
    expect(field?.pipeAt).toBe(5)
    expect(field?.pipeWidth).toBe(2)
  })
})

describe('planWikilinkFieldEdit（pipeEscape：格内确认与转阶段写转义竖线，#381 T06）', () => {
  it('confirm 无分隔符：替换文件字段并在闭围栏前补转义竖线别名，光标在分隔符前', () => {
    const plan = planWikilinkFieldEdit(escFieldOf('[[A]]', 3), 'confirm', 3, ESC_FANGAN)
    expect(applyPlan('[[A]]', plan!)).toBe('[[../资料/方案.md¦\\|方案]]')
  })

  it('confirm 已有转义分隔符：只替换文件字段，转义别名原样保留、光标落转义管前', () => {
    const plan = planWikilinkFieldEdit(escFieldOf('[[A\\|手写]]', 3), 'confirm', 3, ESC_FANGAN)
    expect(applyPlan('[[A\\|手写]]', plan!)).toBe('[[../资料/方案.md¦\\|手写]]')
  })

  it('| 转阶段无分隔符：插转义竖线且光标落其后（格内不写裸竖线）', () => {
    const plan = planWikilinkFieldEdit(escFieldOf('[[A]]', 3), '|', 3, null)
    expect(applyPlan('[[A]]', plan!)).toBe('[[A\\|¦]]')
  })

  it('| 转阶段无高亮已有转义分隔符：复用，光标跳到竖线之后（越过两字符）', () => {
    const plan = planWikilinkFieldEdit(escFieldOf('[[A\\|B]]', 3), '|', 3, null)
    expect(applyPlan('[[A\\|B]]', plan!)).toBe('[[A\\|¦B]]')
  })

  it('| 转阶段有高亮：补全文件后插转义管', () => {
    const plan = planWikilinkFieldEdit(escFieldOf('[[A]]', 3), '|', 3, ESC_FANGAN)
    expect(applyPlan('[[A]]', plan!)).toBe('[[../资料/方案.md\\|¦]]')
  })

  it('标题阶段 confirm：补别名写转义竖线，光标在分隔符前（与文件阶段同规则）', () => {
    const line = '[[A.md#预x]]'
    const plan = planWikilinkFieldEdit(escFieldOf(line, 9), 'confirm', 9, null, YUSUAN)
    expect(applyPlan(line, plan!)).toBe('[[A.md#预算¦\\|方案]]')
  })

  it('标题阶段 | 已有转义分隔符：复用，光标跳转义管后', () => {
    const line = '[[A.md#H\\|手写]]'
    const plan = planWikilinkFieldEdit(escFieldOf(line, 8), '|', 8, null, YUSUAN)
    expect(applyPlan(line, plan!)).toBe('[[A.md#预算\\|¦手写]]')
  })

  it('块阶段 confirm：补别名写转义竖线，光标在分隔符前', () => {
    const line = '[[A.md#^abc1]]'
    const plan = planWikilinkFieldEdit(escFieldOf(line, 11), 'confirm', 11, null, null, { blockId: 'abc1', alias: 'A' })
    expect(applyPlan(line, plan!)).toBe('[[A.md#^abc1¦\\|A]]')
  })

  it('# 转阶段不触分隔符：插 # 与光标跳转不受 pipeWidth 影响', () => {
    const plan = planWikilinkFieldEdit(escFieldOf('[[A\\|B]]', 3), '#', 3, null)
    expect(applyPlan('[[A\\|B]]', plan!)).toBe('[[A#¦\\|B]]')
  })
})
