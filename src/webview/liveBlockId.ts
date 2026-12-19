// 块 id 标记 live 淡化装饰（#163 验收反馈）：行尾 ` ^id` 与独立行 `^id`
// 双形态发射 mark 装饰（类 vsidian-block-id，正文前景低混入淡化——见
// main.css 与 styleContract 条目 block-id-mark）。识别同源于 shared/blockId
// （scanBlockIdMarks）：跳过围栏内部与跨行行内代码，闭栏行尾标记仍命中。
//
// 装饰为常显（无光标交互态——块 id 是结构标记，复制块链接入口在右键
// 菜单/快捷键，不经光标显形）。StateField 在 docChanged 后重建。
import { Range, StateField, type EditorState, type Extension, type Text } from '@codemirror/state'
import type { Tree } from '@lezer/common'
import { Decoration, type DecorationSet } from '@codemirror/view'
import { EditorView } from '@codemirror/view'
import { scanBlockIdMarks } from '../shared/blockId'
import { frontmatterHeadText, frontmatterRange, type SourceRange } from '../shared/markdownDoc'
import { liveDecorationsField } from './liveDecorations'

const blockIdMarkDeco = Decoration.mark({ class: 'vsidian-block-id' })

/** 全文块 id 标记区间扫描（LF 坐标）：行尾形态 = 前导空白到行尾（含尾随
 *  空白），独立行形态 = 整行；按文档序有序返回 */
export function buildBlockIdMarkRanges(
  doc: Text,
  live?: { rawTree: Tree; fm: SourceRange | null },
): Array<Range<Decoration>> {
  const out: Array<Range<Decoration>> = []
  // 普通文档无标记时不分配全文行数组。
  let hasCaret = false
  for (const chunk of doc) {
    if (chunk.includes('^')) {
      hasCaret = true
      break
    }
  }
  if (!hasCaret) return out
  const fm = live ? live.fm : frontmatterRange(frontmatterHeadText(doc))
  const firstBodyLine = fm ? doc.lineAt(fm.end).number : 0
  for (const mark of scanBlockIdMarks(doc.toJSON(), firstBodyLine, live?.rawTree)) {
    const line = doc.line(mark.line + 1)
    out.push(blockIdMarkDeco.range(line.from + mark.start, line.to))
  }
  return out
}

/** 读当前事务的增量原树，不用经 HTML 边界裁短的呈现树。单独装配时由共享扫描器判定。 */
function blockIdMarks(state: EditorState): DecorationSet {
  return Decoration.set(buildBlockIdMarkRanges(state.doc, state.field(liveDecorationsField, false)))
}

/** 块 id 标记装饰表（docChanged 全量重建） */
export const blockIdMarkField = StateField.define<DecorationSet>({
  create: blockIdMarks,
  update(value, tr) {
    if (!tr.docChanged) {
      return value
    }
    return blockIdMarks(tr.state)
  },
  provide: (f) => EditorView.decorations.from(f),
})

/** 块 id 标记淡化扩展（syncController 装配） */
export const liveBlockId: Extension = [blockIdMarkField]
