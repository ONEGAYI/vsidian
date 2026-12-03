// 原 test:browser --suite=tableCaret 与单脚本入口默认仍执行全部阶段。
// CI 通过 --part 让独立阶段各自计时、超时和落盘；保留原生键鼠与 IME。
import { TABLE_CARET_PARTS } from './groups.mjs'
import { tableCaretPart } from './tableCaretFixtureRuntime.mjs'

const stages = {
  input: () => import('./tableCaretInput.mjs'),
  mermaid: () => import('./tableCaretMermaid.mjs'),
  selection: () => import('./tableCaretSelection.mjs'),
  'code-card': () => import('./tableCaretCodeCard.mjs'),
}

for (const part of tableCaretPart ? [tableCaretPart] : TABLE_CARET_PARTS) {
  await stages[part]()
}
