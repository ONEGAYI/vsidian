// 阅读侧块 id 标记剥离（#163 验收反馈，口径同 htmlComment.ts）：markdown-it
// 解析前删除块 id 标记，阅读视图不渲染标记。
//
// - 行尾形态 ` ^id`：删标记区间（前导空白到行尾），正文保留
// - 独立行形态 `^id`：删整行内容，保留换行（独立行剥成空行，markdown-it
//   连续空行不产 token，无空块）
// - 围栏内部是代码内容不剥；闭围栏行行尾标记是围栏块自身的 id 照剥；
//   开围栏行的 ^ 属 info string 不剥（未闭合围栏延伸到文件末行）
// - 行数不变是坐标系承诺（readingBlocks 的 token.map 行号与 env.lineStarts
//   均为原文坐标——锚点取行首/行尾偏移，行内偏移不参与，口径同
//   stripHtmlComments）
//
// 识别同源于 shared/blockId（跳过容器围栏与跨行行内代码）。仅影响阅读渲染输入
// （splitBody 的 body 切片）：查找、写回、源码文本不经本函数。
import { scanBlockIdMarks } from '../shared/blockId'

/** 阅读渲染输入的块 id 标记剥离：全文（body 切片）→ 删除标记。纯函数 */
export function stripBlockIdMarks(text: string, onRemoved?: (from: number, to: number) => void): string {
  if (!text.includes('^')) {
    return text
  }
  const lines = text.split('\n')
  const out: string[] = []
  let line = 0
  let lineFrom = 0
  let keptFrom = 0
  for (const mark of scanBlockIdMarks(lines)) {
    while (line < mark.line) lineFrom += lines[line++]!.length + 1
    const from = lineFrom + mark.start
    const to = lineFrom + lines[line]!.length
    onRemoved?.(from, to)
    out.push(text.slice(keptFrom, from))
    keptFrom = to // 保留行末换行，后续标记始终按原文坐标处理
  }
  if (!out.length) return text
  out.push(text.slice(keptFrom))
  return out.join('')
}
