// 符号自动补全的编辑器适配层（工单 #123）：把 shared/symbols 的注册表
// 接进 CM6 事务流。
//
// 形态（架构约定：注册表存静态元数据，本层负责事件/选区/事务派发）：
// - 拦截点 EditorState.transactionFilter（先例 tableEditing 的
//   normalizeBlankRowInput）。#597 方案 3 起键入路径与 IME 路径同构
//   （原始输入 → 行为链 → 内置兜底）：键入起始符号的单条插入事务
//   **放行原始单字符**（不再原子改写为 open+close 一笔）——行为链经
//   maybeDriveAddonBehaviors 以原始形态（inputText='('）驱动恰一次，
//   内置兜底在微任务时点补闭合 + addAutoclosePair（自动状态登记移到
//   attempt——与下一按键之间只隔微任务，事件循环保证不可达竞态）；
//   原始事务带 symbolRawInput 注解强制暂缓出站，兜底触碰暂缓并入同段，
//   flush 单笔 edit.request = 宿主撤销一次整体恢复（两笔均在同一事件
//   循环任务内完成，微任务先于渲染，用户不可见中间态）。
// - 闭合越过：紧贴闭合符号再键入同一符号 → 越过闭合符号（零写回、
//   零编辑历史）。12 项括号/引号的任意空对（含手打/粘贴/重载后）与
//   Markdown 自动空对在 filter 内直接改写为零插入纯选区事务；中文弯引号
//   非空未闭合引文紧贴闭引号时的直接键入跳过走 #597 原始放行 + 微任务
//   兜底撤回（先驱动附加组件行为链，无接管时暂缓段净变更抵消为空、维持
//   零宿主写回）。
// - 多光标中文弯引号：多空光标同时输入中文弯引号（“/”/‘/’）共享同一份
//   正文反扫预算逐点规划，走原始放行 + 单笔微任务兜底（维持行为链优先
//   与单步撤销）；其余符号继续沿用 #123 单光标门控。
// - 空对退格：自动补出的空对（含 Markdown 触发符）与 12 项括号/引号的
//   任意空对（含手打/粘贴/重载后）内部退格同删两侧（keymap，先于表格/
//   默认删除链）；非自动来源的 Markdown 触发符与对内已有内容不接管。
// - IME：组合期间（compositionstart..compositionend）不干预（filter 读
//   symbolComposing StateField 拦截组合中间事务；标志经 DOM 事件维护，
//   compositionend 后延迟一个宏任务复位——同步 dispatch 会打断 CM6 的
//   组合定稿 flush 与 DOM 写回，tableComposition 先例同款延迟）。提交
//   补全由 compositionend 钩子的微任务 attempt 统一触发（CM6 InputState
//   的监听先于扩展 handler，定稿 flush 微任务先行完成，attempt 执行时
//   光标左侧已是提交文本；attempt 的 dispatch 与组合净输入在
//   deferredLocal 合并，flush 单笔出站 = 宿主撤销一次整体恢复，幂等检查
//   防双补；dispatch 携带 builtinEditOrigin 注解（#595）——行为链不
//   消费该内置加工事务，IME 定稿已由 #593 补驱动以干净形态驱动过一次）。
//   组合开始时有非空选区则 attempt 让位（读
//   symbolCompositionState 快照——提交归 #124 的包裹重建路径，同一提交
//   只允许一条路径生效）。提交完整符号对（一次两个字符）不命中单字符
//   形态，天然不补。
// - 粘贴/拖放：按 userEvent（input.paste / input.drop）排除。
// - 代码上下文：chainAt 命中围栏/缩进代码块、行内代码、CodeMark/
//   CodeInfo 边界或 frontmatter（liveDecorationsField 的增量树与 fm，
//   不全文重解析）；HTML 块同代码口径。括号引号照补，Markdown 强调
//   抑制（shared/symbols 的 allowInCode 登记）。
// - 表格格区选区（tableRegionField 非 null）不接管：格区替换语义归
//   tableEditing 的 replaceTableRegionInput；普通文本选区同样放行
//   （选区包裹归 #124）。
// - 自动来源状态（autoclosePairsField）：仅本模块的补全事务写入
//   （不把人工输入当自动状态）；文档变化经 mapPos 平移，对内字符被
//   改写或区间越界即失效；外部同步（externalSync 注解的 doc.changed/
//   resync/full sync）整体清空——外部替换或重载不残留过期位置。
//
// 装配顺序：置于 tableEditing 之后（扩展数组靠后者先匹配/先过滤）——
// 符号补全先于表格的空白行规范化与格区替换看到事务（无选区单字符
// 场景与它们互斥，先判先退），Backspace 链先于表格的删除命令（自动
// 空对是更具体的编辑器状态）。
import { ChangeSet, EditorSelection, EditorState, StateEffect, StateField, Transaction } from '@codemirror/state'
import { EditorView, keymap, type Command } from '@codemirror/view'
import {
  CJK_QUOTE_REVERSE_SCAN_LIMIT,
  findAutocloseEntry,
  isBracketOrQuotePair,
  planCjkQuoteKey,
  shouldAutoclose,
  type SymbolPairEntry,
} from '../shared/symbols'
import { addonSyntaxInlineAt, addonSyntaxLineTypeAt, type AddonSyntaxSource } from '../shared/addonSyntaxApi'
import { scanMathRanges, type MathOccurrence } from '../shared/math'
import { getCompositionSelectionSnapshot } from './symbolCompositionState'
import { externalSync, builtinEditOrigin, symbolRawInput, addonEditEpoch } from './syncController'
import { liveDecorationsField } from './liveDecorations'
import { mathBlocksField } from './liveMath'
import { BLOCK_CODE_NODES } from './fenceEscape'
import { tableRegionField } from './tableRegionSelection'
import { blankRowRawInput } from './tableEditing'
import { independentTableInput } from './tableCellInput'
import { chainAt } from '../shared/markdownDoc'

/** 代码上下文节点（含边界标记）：CodeMark/CodeInfo 归入围栏内部口径 */
const CODE_CONTEXT_NODES = new Set([
  'FencedCode', 'CodeText', 'CodeBlock', 'InlineCode', 'CodeMark', 'CodeInfo', 'HTMLBlock',
])

/** 自动补出的空符号对区间（open.from .. close.to，事务后坐标）；携带
 * open/close 文本用于后续失效校验（对内字符不再是 open+close 即失效） */
interface AutoclosePairSpan {
  from: number
  to: number
  open: string
  close: string
}

const setSymbolComposing = StateEffect.define<boolean>()
const addAutoclosePair = StateEffect.define<AutoclosePairSpan>()

type TypedAutocloseAction = 'close' | 'open-pair' | 'skip' | 'keep'

interface TypedAutocloseEntry {
  /** 放行事务后，原始插入单字符所在区间起点：[posAfterRaw, posAfterRaw + inserted.length) */
  readonly posAfterRaw: number
  /** 放行事务实际插入的原始单字符（普通补全等于 open；中文右引号开新对等于 close） */
  readonly inserted: string
  readonly open: string
  readonly close: string
  /** 微任务兜底动作：补闭合 / 右引号换对 / 撤回并越过已有闭符号 / 保持原样 */
  readonly action: TypedAutocloseAction
  /** #600 blankRow 规范化重映射在场时给出闭合落地后的光标（整行重建的
   *  光标语义随 base——在闭合符后；普通键入路径缺省居中） */
  readonly cursorAfterClose?: number
}

/** #597 键入路径兜底材料：filter 时点判定（注册表命中 + shouldAutoclose /
 *  planCjkQuoteKey 通过 + 格区/选区/组合等全部门控已过），随放行事务经
 *  effect 流动到本组 updateListener——filter 无 view 句柄（CM6
 *  transactionFilter 只见事务），per-view WeakMap 暂存不可达，事务内载体
 *  是唯一通道；微任务同一事件循环内消费即逝，无跨事务残留 */
interface TypedAutoclosePending {
  /** 按文档升序排列的逐光标兜底条目（单光标长 1；多光标仅中文弯引号产生） */
  readonly entries: readonly TypedAutocloseEntry[]
  /** 长度基准（放行事务后的文档长度）：行为链任何净改写必破坏它——
   *  同步组件产出保留开符号与光标位置时（评审 001），追加式校验的
   *  「光标紧邻 + 左邻字符」两项都仍满足、无法分辨；正常嵌套（在
   *  既有闭合符内键入）以当次事务后长度为基准，不受既有文本影响 */
  readonly docLength: number
  /** 组件修饰纪元（评审 001 续）：等长改写（净长度为零）不破坏长度
   *  基准——「净长度为零」不等于「未修改」，纪元是组件触碰的唯一
   *  可辨证据 */
  readonly editEpoch: number
}

const pendingTypedAutoclose = StateEffect.define<TypedAutoclosePending>()

/** 组合进行中标志（compositionstart..compositionend；end 同步复位——
 * 见头注释 IME 节：定稿事务晚于 compositionend，若延迟复位会把提交
 * 单个起始符号的补全一并吞掉） */
const symbolComposing = StateField.define<boolean>({
  create: () => false,
  update(value, tr) {
    for (const effect of tr.effects) {
      if (effect.is(setSymbolComposing)) value = effect.value
    }
    return value
  },
})

interface CompositionNetTrack {
  readonly netChanges: ChangeSet
  readonly invalidated: boolean
}

/** 本轮 IME 组合净变更追踪（compositionstart 归零、期间仅累积本地组合输入、
 *  宏任务复位清空）：用于多光标定稿时精确证明哪些位置实际收到了单字符纯插入，
 *  防止同一 DOM 文本节点内未参与定稿的副光标把紧邻旧字符误判为本次输入。 */
const compositionNetTrack = StateField.define<CompositionNetTrack | null>({
  create: () => null,
  update(value, tr) {
    let next = value
    for (const effect of tr.effects) {
      if (effect.is(setSymbolComposing)) {
        next = effect.value
          ? { netChanges: ChangeSet.empty(tr.newDoc.length), invalidated: false }
          : null
      }
    }
    if (next === null || !tr.docChanged) {
      return next
    }
    if (next.invalidated || tr.annotation(externalSync) || tr.annotation(builtinEditOrigin)) {
      return { netChanges: next.netChanges, invalidated: true }
    }
    return { netChanges: next.netChanges.compose(tr.changes), invalidated: false }
  },
})

/** 自动来源跟踪：补全事务追加、常规变更平移并校验、外部同步清空 */
const autoclosePairs = StateField.define<readonly AutoclosePairSpan[]>({
  create: () => [],
  update(pairs, tr) {
    if (tr.annotation(externalSync)) {
      // 外部增量/全文重载：位置语义不可靠，整体失效
      return []
    }
    let next: AutoclosePairSpan[] = [...pairs]
    if (tr.docChanged) {
      // 旧对按本事务变更平移（旧坐标 → 新坐标）；删穿/越界即失效
      next = []
      for (const pair of pairs) {
        const from = tr.changes.mapPos(pair.from, 1)
        const to = tr.changes.mapPos(pair.to, -1)
        if (from < to && to <= tr.newDoc.length) {
          next.push({ ...pair, from, to })
        }
      }
    }
    for (const effect of tr.effects) {
      if (effect.is(addAutoclosePair)) {
        // 补全事务自带新坐标（本事务产物），不再经 mapPos 平移；支持多光标同笔追加
        next = [...next, effect.value]
      }
    }
    // 对内字符不再是 open+close（对内输入了内容或被改写）：失效。
    // 逐项 sliceString 的成本与自动对数量同阶（每次补全至多 +1，用户
    // 消费即越过/删除），不随文档体量增长
    return next.filter((pair) => tr.newDoc.sliceString(pair.from, pair.to) === pair.open + pair.close)
  },
})

/** 代码上下文判定（#123 口径：增量树 + frontmatter；树未就绪按代码
 *  处理不可靠，返回 true 使 Markdown 触发符被抑制——括号引号不受影响）。
 *  #124 选区包裹复用同一口径（导出共享，不另设判定） */
export function inCodeContext(state: EditorState, pos: number): boolean {
  const field = state.field(liveDecorationsField, false)
  if (!field) {
    return true
  }
  if (field.fm && pos >= field.fm.start && pos <= field.fm.end) {
    return true
  }
  const chain = chainAt(field.tree, pos)
  return chain.some((node) => CODE_CONTEXT_NODES.has(node.name))
}

/**
 * 行为链驱动的代码上下文（#649）：frontmatter 与块级代码/块级 HTML——
 * **不含行内代码**（InlineCode/CodeMark）。与 inCodeContext（#123/#124
 * 符号补全面口径，行内代码仍排除）拆分：附加组件输入规则的唯一可触达
 * 通道是行为链，上游 easy-typing 的 tryProcessInput 无行内代码排除
 * （cm_extensions.ts:401 仅排表格行）——若门控沿用符号口径，行内代码
 * 内的输入永不驱动组件，`builtin-conv-codeblock`（`·` 升级代码块）类
 * 「触发形态在行内代码内」的规则结构性不可达。节点集共用 fenceEscape
 * 的 BLOCK_CODE_NODES（块级语义单点维护，围栏标记位置仍被父节点
 * FencedCode 覆盖）。消费方仅行为链驱动（liveInstance 键入与 IME 定稿
 * 两处门控），符号补全/选区包裹/双链联想守卫继续用 inCodeContext。
 */
export function inBlockCodeContext(state: EditorState, pos: number): boolean {
  const field = state.field(liveDecorationsField, false)
  if (!field) {
    return true
  }
  if (field.fm && pos >= field.fm.start && pos <= field.fm.end) {
    return true
  }
  const chain = chainAt(field.tree, pos)
  return chain.some((node) => BLOCK_CODE_NODES.has(node.name))
}

/** 光标左侧紧邻的同字符连续长度（键入前状态；pos 为插入点） */
function runBeforeOf(state: EditorState, pos: number, ch: string): number {
  let count = 0
  let at = pos - 1
  while (at >= 0 && count < 64 && state.sliceDoc(at, at + 1) === ch) {
    count++
    at--
  }
  return count
}

const NON_PROSE_LINE_KINDS = new Set(['frontmatter', 'code', 'formula', 'table'])

function isInInlineCode(
  tree: AddonSyntaxSource['tree'],
  pos: number,
  forInsertionPoint: boolean,
): boolean {
  if (!tree) {
    return false
  }
  const chain = chainAt(tree, pos)
  for (const node of chain) {
    if (node.name === 'InlineCode') {
      return forInsertionPoint
        ? pos > node.from && pos < node.to
        : pos >= node.from && pos < node.to
    }
  }
  return false
}

/** 构造可多光标共享的中文弯引号正文判定器（复用 shared/addonSyntaxApi，
 *  按行缓存行类型与行内公式区间，整笔共享一份 128K 工作预算，每行只扣一次） */
function createSharedProseChecker(
  state: EditorState,
  mapPos: (logicalPos: number) => number = (p) => p,
): (logicalPos: number, forInsertion: boolean) => boolean | null {
  const deco = state.field(liveDecorationsField, false)
  if (!deco) {
    return () => null
  }
  const source: AddonSyntaxSource = {
    doc: state.doc,
    tree: deco.tree,
    fm: deco.fm ?? null,
    mathBlocks: state.field(mathBlocksField, false) ?? [],
  }
  let remainingWork = CJK_QUOTE_REVERSE_SCAN_LIMIT
  const lineCache = new Map<number, { prose: boolean; inlineMath: readonly MathOccurrence[] | null }>()

  return (logicalPos: number, forInsertion: boolean): boolean | null => {
    const actualPos = Math.min(Math.max(0, mapPos(logicalPos)), state.doc.length)
    const line = state.doc.lineAt(actualPos)
    let cached = lineCache.get(line.from)
    if (cached === undefined) {
      remainingWork -= line.length + 1
      if (remainingWork < 0) {
        return null
      }
      const lineJudge = addonSyntaxLineTypeAt(source, actualPos)
      const prose =
        !NON_PROSE_LINE_KINDS.has(lineJudge.kind) &&
        !lineJudge.nodeNames.includes('HTMLBlock')
      // 仅对正文行惰性扫描一次行内公式，后续同行的引号直接区间命中，不重复扣预算
      const inlineMath = prose && line.text.includes('$') ? scanMathRanges([line.text], line.from) : null
      cached = { prose, inlineMath }
      lineCache.set(line.from, cached)
    }
    if (!cached.prose) {
      return false
    }
    if (isInInlineCode(source.tree, actualPos, forInsertion)) {
      return false
    }
    if (cached.inlineMath) {
      for (const hit of cached.inlineMath) {
        if (forInsertion ? actualPos > hit.from && actualPos < hit.to : actualPos >= hit.from && actualPos < hit.to) {
          // 精确复核：避免链接内 $ 被误判，仅在命中候选区间时按点调一次 addonSyntaxInlineAt
          if (addonSyntaxInlineAt(source, actualPos).kind === 'formula') {
            return false
          }
        }
      }
    }
    return true
  }
}

/** 构造零插入纯选区闭合越过事务（不产生 doc 变更与写回） */
function skipCloseSpec(to: number, keepEvent: ReturnType<typeof Transaction.userEvent.of> | undefined) {
  return {
    changes: [],
    selection: EditorSelection.cursor(to),
    annotations: keepEvent,
  }
}

/** 构造 #597 原始单字符放行事务（附 symbolRawInput 强制暂缓与兜底 effect） */
function passThroughAutocloseSpec(
  tr: Transaction,
  pending: TypedAutoclosePending,
  keepEvent: ReturnType<typeof Transaction.userEvent.of> | undefined,
) {
  const independent = tr.annotation(independentTableInput)
  return {
    changes: tr.changes,
    selection: tr.selection,
    effects: pendingTypedAutoclose.of(pending),
    annotations: [...(keepEvent ? [keepEvent] : []), symbolRawInput.of(true),
      ...(independent ? [independentTableInput.of(independent)] : [])],
    scrollIntoView: tr.scrollIntoView,
  }
}

/** 光标两侧是否恰为注册表括号/引号的空对 `open|close`（不区分自动补出、手打或粘贴） */
function matchesBracketOrQuoteEmptyPair(
  state: EditorState,
  pos: number,
  entry: SymbolPairEntry,
): boolean {
  return (
    isBracketOrQuotePair(entry) &&
    pos >= entry.open.length &&
    pos + entry.close.length <= state.doc.length &&
    state.sliceDoc(pos - entry.open.length, pos) === entry.open &&
    state.sliceDoc(pos, pos + entry.close.length) === entry.close
  )
}

/** 同字符单字纯插入序列提取（按文档升序）：每条均为 from===to 的单字符插入
 *  且插入字符一致，否则 null。独立 mismatch 标志判废，防止「插、替、插」复活。 */
function uniformSingleCharInsertionsOf(
  tr: Transaction,
): { ch: string; items: { fromA: number; fromB: number }[] } | null {
  if (tr.changes.empty) {
    return null
  }
  let ch: string | null = null
  const items: { fromA: number; fromB: number }[] = []
  let mismatch = false
  tr.changes.iterChanges((fromA, toA, fromB, _toB, inserted) => {
    if (mismatch) {
      return
    }
    const text = inserted.toString()
    if (fromA !== toA || text.length !== 1) {
      mismatch = true
      return
    }
    if (ch === null) {
      ch = text
    } else if (ch !== text) {
      mismatch = true
      return
    }
    items.push({ fromA, fromB })
  })
  if (mismatch || ch === null || items.length === 0) {
    return null
  }
  return { ch, items }
}

/**
 * 补全/越过的输入改写 filter。门控链（规格 #123 + #749 多光标中文弯引号）：
 * 设置开（扩展经 Compartment 热重配增删，关闭时本 filter 不在装配中）
 * → input 类事务 → 非粘贴/拖放 → 非组合中 → 同字符单字纯插入 →
 * 全空选区且插入点一一对齐 → 非表格格区 → 注册表命中 → 越过或补全判定。
 * 多光标仅对中文弯引号（closeCanOpenPair）开放，其余符号维持单光标门控。
 */
const autocloseInputFilter = EditorState.transactionFilter.of((tr) => {
  if (tr.annotation(builtinEditOrigin)) {
    return tr // 内置兜底/IME 补全派发的事务不重入输入改写
  }
  if (!tr.isUserEvent('input') || tr.isUserEvent('input.paste') || tr.isUserEvent('input.drop')) {
    return tr
  }
  if (tr.startState.field(symbolComposing, false)) {
    return tr
  }
  const parsed = uniformSingleCharInsertionsOf(tr)
  if (!parsed) {
    return tr
  }
  const state = tr.startState
  const selection = state.selection
  if (selection.ranges.length !== parsed.items.length) {
    return tr
  }
  for (let i = 0; i < selection.ranges.length; i++) {
    const range = selection.ranges[i]!
    if (!range.empty || range.head !== parsed.items[i]!.fromA) {
      return tr // 存在非空选区或插入点与光标分离：不接管
    }
  }
  if (state.field(tableRegionField, false)) {
    return tr // 表格格区：替换语义归 replaceTableRegionInput
  }
  const ch = parsed.ch
  const entry = findAutocloseEntry(ch)
  if (!entry) {
    return tr
  }
  const event = tr.annotation(Transaction.userEvent)
  const keepEvent = event ? Transaction.userEvent.of(event) : undefined
  const editEpoch = state.field(addonEditEpoch, false) ?? 0

  // 多光标路径：仅承接中文弯引号（closeCanOpenPair），整笔共享一份正文分类预算与
  // 128K 反扫字符读取预算逐点计划，放行整笔原始多点插入并交微任务单笔兜底（行为链 M1 优先、单步撤销）。
  if (selection.ranges.length > 1) {
    if (!entry.closeCanOpenPair) {
      return tr
    }
    const sharedProse = createSharedProseChecker(state)
    const scanBudget = { remaining: CJK_QUOTE_REVERSE_SCAN_LIMIT }
    const entries: TypedAutocloseEntry[] = []
    let hasActiveAction = false
    for (const item of parsed.items) {
      const pos = item.fromA
      const cjkAction = planCjkQuoteKey({
        docLength: state.doc.length,
        pos,
        ch,
        charAt: (i) => state.sliceDoc(i, i + 1),
        isProseAt: (i) => sharedProse(i, i === pos),
        scanBudget,
      })
      let action: TypedAutocloseAction = 'keep'
      if (cjkAction === 'skip' || cjkAction === 'open-pair') {
        action = cjkAction
      } else if (ch === entry.open) {
        const ctx = {
          charBefore: pos > 0 ? state.sliceDoc(pos - 1, pos) : '',
          charAfter: pos < state.doc.length ? state.sliceDoc(pos, pos + 1) : '',
          runBefore: entry.mirrorAtRunStartOnly ? runBeforeOf(state, pos, ch) : 0,
          inCode: inCodeContext(state, pos),
        }
        if (shouldAutoclose(entry, ctx)) {
          action = 'close'
        }
      }
      if (action !== 'keep') {
        hasActiveAction = true
      }
      entries.push({
        posAfterRaw: item.fromB,
        inserted: ch,
        open: entry.open,
        close: entry.close,
        action,
      })
    }
    if (!hasActiveAction) {
      return tr
    }
    return passThroughAutocloseSpec(tr, {
      entries,
      docLength: tr.newDoc.length,
      editEpoch,
    }, keepEvent)
  }

  const pos = parsed.items[0]!.fromA
  const posAfterRaw = parsed.items[0]!.fromB

  // 空对闭合越过（零插入纯选区，不产生写回）：
  // 1) 自动补出的空对（覆盖所有注册项含 Markdown 自反符）；
  // 2) 括号/引号的任意空对（手打/粘贴/重载后均生效；中文弯引号空对内再键开引号同越过）。
  if (ch === entry.close) {
    const pairs = state.field(autoclosePairs, false) ?? []
    for (const pair of pairs) {
      if (ch === pair.close && pos === pair.from + pair.open.length && pos < pair.to &&
          state.sliceDoc(pos, pair.to) === pair.close) {
        return skipCloseSpec(pair.to, keepEvent)
      }
    }
  }
  if ((ch === entry.close || entry.closeCanOpenPair) && matchesBracketOrQuoteEmptyPair(state, pos, entry)) {
    return skipCloseSpec(pos + entry.close.length, keepEvent)
  }

  // 中文弯引号非空引文跳过与右引号开新对：均走 #597 原始放行 + 微任务兜底
  // （先驱动附加组件行为链 M1；无组件接管时，skip 撤回刚插字符并与暂缓段净抵消为空，
  // 维持零宿主写回且与 IME 路径行为一致）。
  let cjkQuoteAction: ReturnType<typeof planCjkQuoteKey> = 'none'
  if (entry.closeCanOpenPair) {
    const sharedProse = createSharedProseChecker(state)
    cjkQuoteAction = planCjkQuoteKey({
      docLength: state.doc.length,
      pos,
      ch,
      charAt: (i) => state.sliceDoc(i, i + 1),
      isProseAt: (i) => sharedProse(i, i === pos),
    })
    if (cjkQuoteAction === 'skip' || cjkQuoteAction === 'open-pair') {
      return passThroughAutocloseSpec(tr, {
        entries: [{
          posAfterRaw,
          inserted: ch,
          open: entry.open,
          close: entry.close,
          action: cjkQuoteAction,
        }],
        docLength: tr.newDoc.length,
        editEpoch,
      }, keepEvent)
    }
  }

  // 触发补全（仅键入 open；自反符号 open === close 先经越过分支）
  if (ch !== entry.open) {
    return tr
  }
  const charBefore = pos > 0 ? state.sliceDoc(pos - 1, pos) : ''
  const charAfter = pos < state.doc.length ? state.sliceDoc(pos, pos + 1) : ''
  const ctx = {
    charBefore,
    charAfter,
    runBefore: entry.mirrorAtRunStartOnly ? runBeforeOf(state, pos, ch) : 0,
    inCode: inCodeContext(state, pos),
  }
  if (!shouldAutoclose(entry, ctx)) {
    return tr
  }
  // #597/#600 键入路径：放行原始单字符插入，微任务兜底补闭合
  return passThroughAutocloseSpec(tr, {
    entries: [{
      posAfterRaw,
      inserted: ch,
      open: entry.open,
      close: entry.close,
      action: 'close',
    }],
    docLength: tr.newDoc.length,
    editEpoch,
  }, keepEvent)
})

/** 空对内部退格：同删两侧（单笔事务走宿主撤销链）。
 *  自动补出的空对（含 Markdown 触发符）与任意括号/引号空对（含手打/粘贴/重载后）均生效；
 *  非自动来源的 Markdown 触发符空对与已有内容的对不接管。 */
const deleteAutoclosePair: Command = (view) => {
  if (view.compositionStarted) return false
  const state = view.state
  const selection = state.selection
  if (selection.ranges.length !== 1 || !selection.main.empty) return false
  const head = selection.main.head
  for (const pair of state.field(autoclosePairs, false) ?? []) {
    if (head === pair.from + pair.open.length && head < pair.to &&
        state.sliceDoc(pair.from, pair.to) === pair.open + pair.close) {
      view.dispatch({
        changes: { from: pair.from, to: pair.to },
        selection: EditorSelection.cursor(pair.from),
        userEvent: 'delete.symbolPair',
        scrollIntoView: true,
      })
      return true
    }
  }
  if (head >= 1 && head < state.doc.length) {
    const left = state.sliceDoc(head - 1, head)
    const entry = findAutocloseEntry(left)
    if (entry && matchesBracketOrQuoteEmptyPair(state, head, entry)) {
      view.dispatch({
        changes: { from: head - entry.open.length, to: head + entry.close.length },
        selection: EditorSelection.cursor(head - entry.open.length),
        userEvent: 'delete.symbolPair',
        scrollIntoView: true,
      })
      return true
    }
  }
  return false
}

/** IME 组合起点快照：记录组合前的活跃自动对（避免定稿插入清空
 *  autoclosePairs 导致 Markdown 自动空对无法经 IME 越过）与起点正文态
 *  （避免 frontmatter 末行 `---|` 或单行块公式 `$$a$$|` 定稿污染语法树） */
interface CompositionStartSymbolSnapshot {
  readonly pairs: readonly AutoclosePairSpan[]
  readonly cursors: readonly { readonly startPos: number; readonly startProse: boolean | null }[]
}

const compositionStartSnapshots = new WeakMap<EditorView, CompositionStartSymbolSnapshot>()

/** IME 越过派发：吃掉刚提交的重复字符并将光标跳出右侧闭合符号 */
function dispatchCompositionSkip(view: EditorView, insertPos: number, pos: number, closeLen: number): void {
  view.dispatch({
    changes: { from: insertPos, to: pos },
    selection: EditorSelection.cursor(insertPos + closeLen),
    userEvent: 'input.type',
    annotations: builtinEditOrigin.of(true),
    scrollIntoView: true,
  })
}

/** 按升序条目批量派发符号兜底变更（单笔 builtinEditOrigin 事务，同时维护新选区与自动对登记） */
function dispatchBatchAutoclose(
  view: EditorView,
  entries: readonly TypedAutocloseEntry[],
  mainIndex: number,
): void {
  const changes: { from: number; to?: number; insert?: string }[] = []
  const newRanges: ReturnType<typeof EditorSelection.cursor>[] = []
  const effects: StateEffect<AutoclosePairSpan>[] = []
  let delta = 0
  for (const e of entries) {
    const startAfterRaw = e.posAfterRaw
    const endAfterRaw = startAfterRaw + e.inserted.length
    if (e.action === 'close') {
      changes.push({ from: endAfterRaw, insert: e.close })
      const pairFrom = startAfterRaw + delta
      const pairTo = pairFrom + e.open.length + e.close.length
      effects.push(addAutoclosePair.of({ from: pairFrom, to: pairTo, open: e.open, close: e.close }))
      newRanges.push(EditorSelection.cursor(e.cursorAfterClose ?? (pairFrom + e.open.length)))
      delta += e.close.length
    } else if (e.action === 'open-pair') {
      changes.push({ from: startAfterRaw, to: endAfterRaw, insert: e.open + e.close })
      const pairFrom = startAfterRaw + delta
      const pairTo = pairFrom + e.open.length + e.close.length
      effects.push(addAutoclosePair.of({ from: pairFrom, to: pairTo, open: e.open, close: e.close }))
      newRanges.push(EditorSelection.cursor(pairFrom + e.open.length))
      delta += e.open.length + e.close.length - e.inserted.length
    } else if (e.action === 'skip') {
      changes.push({ from: startAfterRaw, to: endAfterRaw })
      newRanges.push(EditorSelection.cursor(startAfterRaw + delta + e.close.length))
      delta -= e.inserted.length
    } else {
      newRanges.push(EditorSelection.cursor(endAfterRaw + delta))
    }
  }
  if (changes.length === 0) {
    return
  }
  view.dispatch({
    changes,
    selection: EditorSelection.create(newRanges, mainIndex),
    effects: effects.length > 0 ? effects : undefined,
    userEvent: 'input.type',
    // #595/#597 内置来源标记：行为链不消费本事务；userEvent 保留 input.*
    // 维持撤销惯例与「一次补全=一笔 edit.request」出站合并不变
    annotations: builtinEditOrigin.of(true),
    scrollIntoView: true,
  })
}

/** 逻辑坐标（剔除 N 个已提交单字符）→ 当前文档坐标（二分查找 O(log K)）：
 *  strict=true 用于位置映射（插入点落到提交字符起点）；strict=false 用于历史字符索引映射 */
function countPrePositionsBefore(prePositions: readonly number[], logicalPos: number, strict: boolean): number {
  let lo = 0
  let hi = prePositions.length
  while (lo < hi) {
    const mid = (lo + hi) >>> 1
    const p = prePositions[mid]!
    if (strict ? p < logicalPos : p <= logicalPos) {
      lo = mid + 1
    } else {
      hi = mid
    }
  }
  return lo
}

/** 多光标 IME 提交的中文弯引号兜底处理：
 *  以本轮真实 composition 净变更证明哪些光标实际收到了单字符纯插入 data，
 *  未收到定稿的副光标强制 keep、不改写旧正文；无法证明时保守整笔放弃。 */
function attemptMultiCursorCompositionQuote(
  view: EditorView,
  data: string,
  entry: SymbolPairEntry,
  startSnapshot: CompositionStartSymbolSnapshot | undefined,
): void {
  const state = view.state
  const track = state.field(compositionNetTrack, false)
  if (!track || track.invalidated || track.netChanges.empty) {
    return
  }
  const committed: { fromA: number; fromB: number }[] = []
  let validPureInsertions = true
  track.netChanges.iterChanges((fromA, toA, fromB, _toB, inserted) => {
    if (!validPureInsertions) {
      return
    }
    if (fromA !== toA || inserted.toString() !== data) {
      validPureInsertions = false
      return
    }
    committed.push({ fromA, fromB })
  })
  if (!validPureInsertions || committed.length === 0) {
    return
  }

  const selection = state.selection
  const heads = selection.ranges.map((r) => r.head)
  for (let i = 1; i < heads.length; i++) {
    if (heads[i]! <= heads[i - 1]!) {
      return
    }
  }
  const committedByEnd = new Map<number, { fromA: number; fromB: number }>()
  for (const item of committed) {
    const endPos = item.fromB + data.length
    if (endPos > state.doc.length || state.sliceDoc(item.fromB, endPos) !== data) {
      return
    }
    committedByEnd.set(endPos, item)
  }
  // 本轮每一条实际插入都必须对应当前某个空光标落点；否则说明选区已偏移，保守放弃
  let matchedCount = 0
  for (const head of heads) {
    if (committedByEnd.has(head)) {
      matchedCount++
    }
  }
  if (matchedCount !== committed.length) {
    return
  }

  const prePositions = committed.map((item) => item.fromA)
  const origDocLength = track.netChanges.length
  const sharedProse = createSharedProseChecker(
    state,
    (logicalPos) => logicalPos + countPrePositionsBefore(prePositions, logicalPos, true),
  )
  const charAtOrig = (logicalIdx: number): string => {
    const actualIdx = logicalIdx + countPrePositionsBefore(prePositions, logicalIdx, false)
    return state.sliceDoc(actualIdx, actualIdx + 1)
  }
  const snapByStartPos = new Map<number, boolean | null>()
  if (startSnapshot) {
    for (const c of startSnapshot.cursors) {
      snapByStartPos.set(c.startPos, c.startProse)
    }
  }

  const entries: TypedAutocloseEntry[] = []
  const scanBudget = { remaining: CJK_QUOTE_REVERSE_SCAN_LIMIT }
  let hasActiveAction = false
  for (const head of heads) {
    const item = committedByEnd.get(head)
    if (!item) {
      // 该光标未收到本轮定稿：保持原位与原文不动，绝不触碰左侧既有字符
      entries.push({
        posAfterRaw: head,
        inserted: '',
        open: entry.open,
        close: entry.close,
        action: 'keep',
      })
      continue
    }
    const insertPos = item.fromB
    const prePos = item.fromA
    const rightMatchesClose = state.sliceDoc(head, head + entry.close.length) === entry.close
    const hasSnap = snapByStartPos.has(prePos)
    const snapProse = hasSnap ? snapByStartPos.get(prePos)! : true
    const startNonProse = hasSnap && snapProse !== true
    const cjkAction = planCjkQuoteKey({
      docLength: origDocLength,
      pos: prePos,
      ch: data,
      charAt: charAtOrig,
      isProseAt: (logicalPos) =>
        logicalPos === prePos && startNonProse
          ? snapProse
          : sharedProse(logicalPos, logicalPos === prePos),
      scanBudget,
    })
    let action: TypedAutocloseAction = 'keep'
    if (cjkAction === 'skip' && rightMatchesClose) {
      action = 'skip'
    } else if (cjkAction === 'open-pair') {
      action = 'open-pair'
    } else if (data === entry.open && !rightMatchesClose) {
      const ctx = {
        charBefore: insertPos >= 1 ? state.sliceDoc(insertPos - 1, insertPos) : '',
        charAfter: head < state.doc.length ? state.sliceDoc(head, head + 1) : '',
        runBefore: entry.mirrorAtRunStartOnly ? runBeforeOf(state, insertPos, data) : 0,
        inCode: inCodeContext(state, head),
      }
      if (shouldAutoclose(entry, ctx)) {
        action = 'close'
      }
    }
    if (action !== 'keep') {
      hasActiveAction = true
    }
    entries.push({
      posAfterRaw: insertPos,
      inserted: data,
      open: entry.open,
      close: entry.close,
      action,
    })
  }
  if (hasActiveAction) {
    dispatchBatchAutoclose(view, entries, selection.mainIndex)
  }
}

/** IME 提交补全（compositionend 主动路径）：Chromium 链路里组合的最终
 * 提交文本与最后候选一致时 DOM 无变化，CM6 不派发定稿事务——补全只能
 * 在组合结束点主动触发。提交 ≠ 最后候选时 CM6 会派发带 compose 标记的
 * 定稿事务（由 filter 处理），本路径的幂等检查（右侧已是闭合符号则
 * 跳过）防止双补。只认「追加式提交」：光标紧邻左侧即提交符号。 */
function attemptCompositionCommitClose(
  view: EditorView,
  data: string,
  commitEditEpoch: number,
  startSnapshot: CompositionStartSymbolSnapshot | undefined,
): void {
  if (data.length !== 1) {
    return // 完整符号对（一次提交两个字符）不补；多字符提交不适用
  }
  const entry = findAutocloseEntry(data)
  if (!entry) {
    return
  }
  if (view.compositionStarted || view.state.readOnly) {
    return
  }
  if (getCompositionSelectionSnapshot(view)) {
    return // 组合开始时有非空选区：提交归 #124 包裹重建路径（互斥，
    // 同一提交只允许一条路径生效；本 attempt 先入队须让位）
  }
  const state = view.state
  if ((state.field(addonEditEpoch, false) ?? 0) !== commitEditEpoch) {
    return // 行为链同步组件已修饰文档：内置兜底让位
  }
  if (state.field(tableRegionField, false)) {
    return
  }
  const selection = state.selection
  if (!selection.ranges.every((r) => r.empty)) {
    return
  }
  if (selection.ranges.length > 1) {
    if (entry.closeCanOpenPair) {
      attemptMultiCursorCompositionQuote(view, data, entry, startSnapshot)
    }
    return
  }
  const pos = selection.main.head
  if (pos < 1 || state.sliceDoc(pos - 1, pos) !== data) {
    return
  }
  const insertPos = pos - 1
  const rightMatchesClose = state.sliceDoc(pos, pos + entry.close.length) === entry.close
  const leftMatchesOpenBeforeCommit =
    insertPos >= entry.open.length &&
    state.sliceDoc(insertPos - entry.open.length, insertPos) === entry.open

  // 1) IME 越过：
  // - 括号/引号空对内提交闭符号（或中文弯引号空对内提交开引号）：吃掉刚提交字符并跳出闭符号；
  // - 自动补出的空对（含 Markdown 触发符）内提交闭符号：比对组合前快照（定稿插入会令
  //   autoclosePairs 现场失效），吃掉并跳出；
  // - 中文弯引号非空未闭合引文紧贴闭引号时，提交同类任一端：同吃掉并跳出。
  if (rightMatchesClose) {
    const inEmptyBracketOrQuote = isBracketOrQuotePair(entry) && leftMatchesOpenBeforeCommit
    const inSnapshotAutoclosePair =
      leftMatchesOpenBeforeCommit &&
      (startSnapshot?.pairs ?? []).some(
        (pair) =>
          data === pair.close &&
          pair.open === entry.open &&
          insertPos === pair.from + pair.open.length &&
          pair.to === insertPos + pair.close.length,
      )
    if ((data === entry.close && (inEmptyBracketOrQuote || inSnapshotAutoclosePair)) ||
        (entry.closeCanOpenPair && inEmptyBracketOrQuote)) {
      dispatchCompositionSkip(view, insertPos, pos, entry.close.length)
      return
    }
  }

  // 2) 中文弯引号反扫判定（提交前逻辑视图：跳过 [insertPos, pos) 刚提交字符；
  //    组合前起点已判定为非正文时沿用起点结论，防止 frontmatter 末行 `---|`
  //    或单行块公式 `$$a$$|` 定稿污染语法树而误判为正文）
  if (entry.closeCanOpenPair) {
    const sharedProse = createSharedProseChecker(state, (i) => (i <= insertPos ? i : i + 1))
    const singleSnap = startSnapshot && startSnapshot.cursors.length === 1 ? startSnapshot.cursors[0] : undefined
    const startNonProse =
      singleSnap !== undefined &&
      singleSnap.startPos === insertPos &&
      singleSnap.startProse !== true
    const action = planCjkQuoteKey({
      docLength: state.doc.length - 1,
      pos: insertPos,
      ch: data,
      charAt: (i) => (i < insertPos ? state.sliceDoc(i, i + 1) : state.sliceDoc(i + 1, i + 2)),
      isProseAt: (i) => (i === insertPos && startNonProse ? singleSnap.startProse : sharedProse(i, i === insertPos)),
    })
    if (action === 'skip' && rightMatchesClose) {
      dispatchCompositionSkip(view, insertPos, pos, entry.close.length)
      return
    }
    if (action === 'open-pair') {
      view.dispatch({
        changes: { from: insertPos, to: pos, insert: entry.open + entry.close },
        selection: EditorSelection.cursor(insertPos + entry.open.length),
        effects: addAutoclosePair.of({
          from: insertPos,
          to: insertPos + entry.open.length + entry.close.length,
          open: entry.open,
          close: entry.close,
        }),
        userEvent: 'input.type',
        annotations: builtinEditOrigin.of(true),
        scrollIntoView: true,
      })
      return
    }
  }

  if (entry.open !== data) {
    return
  }
  if (rightMatchesClose) {
    return // 定稿事务已补过（或手打已有闭合符号）：幂等跳过
  }
  const ctx = {
    charBefore: pos >= 2 ? state.sliceDoc(pos - 2, pos - 1) : '',
    charAfter: pos < state.doc.length ? state.sliceDoc(pos, pos + 1) : '',
    runBefore: entry.mirrorAtRunStartOnly ? runBeforeOf(state, pos - 1, data) : 0,
    inCode: inCodeContext(state, pos),
  }
  if (!shouldAutoclose(entry, ctx)) {
    return
  }
  view.dispatch({
    changes: { from: pos, insert: entry.close },
    selection: EditorSelection.cursor(pos),
    effects: addAutoclosePair.of({
      from: pos - entry.open.length,
      to: pos + entry.close.length,
      open: entry.open,
      close: entry.close,
    }),
    userEvent: 'input.type',
    // #595 内置来源标记：行为链不消费本事务（IME 定稿已由 #593 补驱动
    // 以干净形态驱动过一次）；userEvent 保留 input.* 维持撤销惯例与
    // 「一次补全=一笔 edit.request」出站合并不变
    annotations: builtinEditOrigin.of(true),
    scrollIntoView: true,
  })
}

/** #597 键入路径兜底补全/跳过（filter 放行原始键入后的微任务时点）：
 *  镜像 attemptCompositionCommitClose 的结构与防御。形态校验（追加式）：
 *  各光标仍紧邻原始插入字符之后且左侧字符未被改写、文档长度与组件纪元
 *  未变化——链（M1 微任务先执行）已改写区间或移动光标时让位（组件产出
 *  为终态，零重复内容）。通过则统一以单笔 builtinEditOrigin 事务落地。 */
function attemptTypedAutoclose(view: EditorView, pending: TypedAutoclosePending): void {
  if (view.compositionStarted || view.state.readOnly) {
    return
  }
  const state = view.state
  const selection = state.selection
  if (selection.ranges.length !== pending.entries.length ||
      state.doc.length !== pending.docLength ||
      (state.field(addonEditEpoch, false) ?? 0) !== pending.editEpoch) {
    return // 选区数量改变 / 文档被净改写 / 组件已修饰（含等长，评审 001 续）：让位
  }
  for (let i = 0; i < pending.entries.length; i++) {
    const range = selection.ranges[i]!
    const e = pending.entries[i]!
    if (!range.empty ||
        range.head !== e.posAfterRaw + e.inserted.length ||
        state.sliceDoc(e.posAfterRaw, range.head) !== e.inserted) {
      return // 原始插入已被链改写或光标已移动：整笔让位
    }
    if (e.action === 'skip' && state.sliceDoc(range.head, range.head + e.close.length) !== e.close) {
      return // 右侧闭合符号已变化：让位
    }
  }
  dispatchBatchAutoclose(view, pending.entries, selection.mainIndex)
}

/** 键入补全 pending 是否在本事务上（#600）：blankRow 规范化整行重建会
 *  丢注解（含 symbolRawInput），出站强制暂缓改由 liveInstance 以本判定
 *  等价触发——pending 与 symbolRawInput 在 filter 放行的原始事务上恒同
 *  现，重建路径以 pending 为暂缓证据不弱于原条件 */
export function hasTypedAutoclosePending(tr: Transaction): boolean {
  return tr.effects.some((e) => e.is(pendingTypedAutoclose))
}

/** #597 兜底入队点：键入路径兜底 attempt 的 updateListener。不得从
 *  filter 入队——filter 先于 updateListener 执行，attempt 会抢在链驱动
 *  前落地，打破 SelectKey「键入文本在快照中占据 [replaced.from,
 *  +inputText.length)」坐标不变量（#597 验证报告第二节反证：内置先改写
 *  后补发原始载荷必产出重复内容）。
 *  **装配序实证修正（#597 实施发现）**：updateListener 按扩展数组**正序**
 *  执行（靠前者先，裸 CM6 与 liveInstance 装配双重实验钉住——原方案
 *  「数组靠后者先执行」的假设不成立），因此本 listener **不在符号组内
 *  装配**，而由 liveInstance 装配在主簿记 listener（链驱动入队点）之后
 *  （数组更后段 = 更晚执行）——主簿记先入队链驱动微任务（M1），本
 *  listener 后入队兜底微任务（M3），微任务 FIFO 保证执行序（ADR-0020
 *  裁决一；symbolTypedPath 测试钉住）。常驻装配（不随设置 Compartment
 *  退出）：filter 关闭时无 pending effect 在途，本 listener 零成本。 */
export const typedAutocloseScheduler = EditorView.updateListener.of((update) => {
  for (const tr of update.transactions) {
    const effect = tr.effects.find((e) => e.is(pendingTypedAutoclose))
    if (effect) {
      // #600 blankRow 规范化重映射：pending 的 pos/docLength 是 filter 时
      // 点（规范化前）坐标——normalizeBlankRowInput 整行重建后原样转发
      // 了 effect，这里按重建事务携带的原始载荷注解换算到规范化后文档
      // （open 落点 = insertAt、长度基准 = 本事务后文档长度、光标随 base
      // 语义在闭合符后）。注册表 open 不含 | 与换行，escapeCellText 恒
      // 等长——若未来出现会变宽的转义，attempt 的追加式校验自然让位
      const raw = tr.annotation(blankRowRawInput)
      const base = effect.value
      const pending: TypedAutoclosePending =
        raw && base.entries.length === 1 && base.entries[0]!.action === 'close'
          ? {
              ...base,
              entries: [{
                ...base.entries[0]!,
                posAfterRaw: raw.insertAt,
                cursorAfterClose: raw.insertAt + base.entries[0]!.open.length + base.entries[0]!.close.length,
              }],
              docLength: tr.newDoc.length,
            }
          : base
      queueMicrotask(() => attemptTypedAutoclose(update.view, pending))
    }
  }
})

/** 组合标志复位的延迟句柄（compositionend 后一个宏任务复位——CM6 的
 * 组合定稿 flush 与 DOM 写回发生在这窗口内，同步 dispatch 会打断定稿
 * （tableComposition 先例同款延迟；tableCaret 的 IME 回归实证） */
const composingResetTimers = new WeakMap<EditorView, ReturnType<typeof setTimeout>>()

/** IME 组合状态跟踪：compositionstart/update 置位；compositionend 延迟
 * 一个宏任务复位（composingResetTimers 注释）。时序设计（写回一笔的
 * 关键）：CM6 InputState 的 compositionend 监听先于扩展 handler 注册，
 * 其定稿 flush 微任务先入队——本 handler 的微任务 attempt 随后执行，
 * 此时文档已是提交文本（提交==候选：组合事务已写入；提交≠候选：定稿
 * flush 已替换），attempt 补全的 dispatch 又因 deferredLocal 存在与组合
 * 净输入合并，flush 时单笔 edit.request 出站 = 宿主撤销一次整体恢复。 */
const symbolCompositionTracker = EditorView.domEventHandlers({
  compositionstart: (_event, view) => {
    const timer = composingResetTimers.get(view)
    if (timer !== undefined) {
      clearTimeout(timer)
      composingResetTimers.delete(view)
    }
    const sel = view.state.selection
    if (sel.ranges.length >= 1 && sel.ranges.every((r) => r.empty)) {
      const sharedProse = createSharedProseChecker(view.state)
      compositionStartSnapshots.set(view, {
        pairs: view.state.field(autoclosePairs, false) ?? [],
        cursors: sel.ranges.map((r) => ({
          startPos: r.head,
          startProse: sharedProse(r.head, true),
        })),
      })
    } else {
      compositionStartSnapshots.delete(view)
    }
    // 常规正文下每轮组合起点均派发 setSymbolComposing(true)，确保连续组合下 compositionNetTrack 归零；
    // 表格矩形格区活跃且 symbolComposing 已置位时不重复派发，避免触发 tableCellInput.update 的 removeAllRanges 打断组合态
    if (!view.state.field(symbolComposing, false) || !view.state.field(tableRegionField, false)) {
      view.dispatch({ effects: setSymbolComposing.of(true) })
    }
  },
  compositionend: (event, view) => {
    if (!view.state.field(symbolComposing, false)) {
      compositionStartSnapshots.delete(view)
      return
    }
    const data = (event as CompositionEvent).data ?? ''
    const commitEditEpoch = view.state.field(addonEditEpoch, false) ?? 0
    const startSnapshot = compositionStartSnapshots.get(view)
    compositionStartSnapshots.delete(view)
    queueMicrotask(() => attemptCompositionCommitClose(view, data, commitEditEpoch, startSnapshot))
    composingResetTimers.set(view, setTimeout(() => {
      composingResetTimers.delete(view)
      if (view.state.field(symbolComposing, false)) {
        view.dispatch({ effects: setSymbolComposing.of(false) })
      }
    }, 0))
  },
})

/** 装配入口（syncController 经 Compartment 按设置热重配；顺序约束见
 * 头注释——置于 tableEditing 之后）。#597 兜底入队点
 * typedAutocloseScheduler 不在此装配——见其注释（liveInstance 装配在
 * 主簿记 listener 之后）。 */
export const symbolAutocomplete = [
  symbolComposing,
  compositionNetTrack,
  autoclosePairs,
  symbolCompositionTracker,
  autocloseInputFilter,
  keymap.of([{ key: 'Backspace', run: deleteAutoclosePair }]),
]
