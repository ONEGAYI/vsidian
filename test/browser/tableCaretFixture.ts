// 原生浏览器输入回归：装配生产 webview 控制器，输入只由浏览器键盘/IME 发起。
// KaTeX 样式与生产 webview 同源引入（katex.min.css 经 esbuild 字体裁剪插件
// 打包，字体产物化到 assets/）——公式场景在真实 KaTeX 样式下回归。
import 'katex/dist/katex.min.css'
import type { AddonInputContext } from '../../src/shared/addonBehaviors'
import { AddonBehaviorRuntime } from '../../src/webview/addonBehaviors'
import { AddonViewRegistry } from '../../src/webview/addonViews'
import { WebviewSyncController } from '../../src/webview/syncController'
import { Compartment, EditorState } from '@codemirror/state'
import { EditorView, keymap } from '@codemirror/view'
import { defaultKeymap } from '@codemirror/commands'
import { getTableOptimizeStats } from '../../src/webview/tableHeightPlan'
import { metricsCompartment, tableMetricsFacet } from '../../src/webview/tableMetrics'
import '../../src/webview/main.css'

// 桥接 stub：记录最近一条出站消息（#81 复制链路断言依据；生产链路由宿主
// 消费，测试只观测消息形态与载荷）。#372 另计 edit.request 出站条数——
// 「布局变更零写回」的浏览器侧证据。
;(window as unknown as Record<string, unknown>)['__editRequests'] = 0
const controller = new WebviewSyncController({
  postMessage(message) {
    ;(window as unknown as Record<string, unknown>)['__lastHostMessage'] = message
    if ((message as { kind?: string }).kind === 'edit.request') {
      ;(window as unknown as { __editRequests: number })['__editRequests'] += 1
    }
  },
  getState() {
    return undefined
  },
  setState() {},
})
const editability = new Compartment()
controller.mount(document.getElementById('app')!, [keymap.of(defaultKeymap), editability.of([])])
const tableRuleInputs: [userEvent: string, inputText: string][] = []
const tableRuleReplacements: AddonInputContext['replaced'][] = []
Object.assign(window, { initTable(text: string) {
  controller.handleHostMessage({ kind: 'init', sessionId: 'native-input',
    docUri: 'file:///table.md', version: 1, text })
}, ackEdit(seq: number) {
  controller.handleHostMessage({ kind: 'edit.ack', seq, ok: true, version: seq + 1 })
}, registerTableInlineCodeRule() {
  const views = new AddonViewRegistry()
  const runtime = new AddonBehaviorRuntime({
    snapshotOf: (id) => views.snapshotOf(id),
    docUriOf: (id) => views.infoOf(id)?.targetDocUri,
    submitEdit: (addonId, opId, instanceId, request) => views.submitEdits({ addonId, opId, instanceId, request }),
    log: () => {},
  })
  const addonId = 'test.typing'
  let op = 0
  runtime.bindOpIdAllocator(addonId, () => `g1-op${++op}`)
  const result = runtime.register(addonId, 1, {
    id: 'inline-code',
    name: 'Inline code fixture',
    onInput({ userEvent, snapshot, inputText, replaced }: AddonInputContext) {
      tableRuleInputs.push([userEvent, inputText])
      tableRuleReplacements.push(replaced)
      const head = snapshot.selections[0]!.head
      if (inputText !== '·' || replaced !== null || snapshot.text.slice(head - 2, head) !== '··') return null
      return { changes: [{ offset: head - 2, length: 2, text: '``' }], selection: { anchor: head - 1, head: head - 1 } }
    },
  })
  if (!result.ok) throw new Error(result.reason)
  controller.attachAddonViews(views)
  controller.attachAddonBehaviorDrive(({ instanceId, ...input }) => { void runtime.driveInput(instanceId, input) })
}, tableRuleInputs() {
  return tableRuleInputs
}, tableRuleReplacements() {
  return tableRuleReplacements
}, setTableInputMode(readOnly: boolean, editable: boolean) {
  controller.getView()!.dispatch({ effects: editability.reconfigure([
    EditorState.readOnly.of(readOnly), EditorView.editable.of(editable),
  ]) })
}, readEditor() {
  const view = EditorView.findFromDOM(document.querySelector('.cm-editor')!)!
  const head = view.state.selection.main.head
  return { text: view.state.doc.toString(), head, from: view.state.selection.main.from,
    to: view.state.selection.main.to, line: view.state.doc.lineAt(head).number }
},
// #484 表格感知选区层：源文本精确选区（零宽格等无法用键盘全选覆盖的形态）
selectRange(from: number, to: number) {
  const view = controller.getView()
  if (!view) return false
  view.dispatch({ selection: { anchor: from, head: to } })
  return true
},
// #372 高度优化观测口：调度层统计（完整搜索/发布/丢弃）与度量就绪探针
tableOptimizeStats() {
  return getTableOptimizeStats()
},
tableMetricsReady() {
  const view = controller.getView()
  const metrics = view?.state.facet(tableMetricsFacet)
  return { availablePx: metrics?.availablePx ?? 0, contentPx: metrics?.contentPx ?? 0 }
},
refreshTableLayout() {
  const view = controller.getView()!
  const metrics = view.state.facet(tableMetricsFacet)!
  view.dispatch({ effects: metricsCompartment.reconfigure(tableMetricsFacet.of({
    ...metrics, contentPx: metrics.contentPx + 1,
  })) })
},
moveCaret(pos: number) {
  const view = controller.getView()
  if (!view) return false
  view.dispatch({ selection: { anchor: pos } })
  return true
}, tableCaretRect() {
  const input = document.activeElement?.classList.contains('vsidian-table-cell-input')
  const drawn = input ? document.querySelector<HTMLElement>('.vsidian-table-cell-input-caret:not([hidden])') : null
  const selection = document.getSelection()
  const rect = drawn?.getBoundingClientRect() ?? (selection?.rangeCount ? selection.getRangeAt(0).getBoundingClientRect() : null)
  return rect ? { x: rect.x, y: rect.y, top: rect.top, bottom: rect.bottom, height: rect.height } : null
}, tableCaretInside(element: HTMLElement) {
  if (document.activeElement?.classList.contains('vsidian-table-cell-input')) {
    const drawn = document.querySelector<HTMLElement>('.vsidian-table-cell-input-caret:not([hidden])')
    if (!drawn) return false
    const rect = drawn.getBoundingClientRect(), box = element.getBoundingClientRect()
    return rect.x >= box.left && rect.x < box.right && rect.top >= box.top && rect.top < box.bottom
  }
  return element.contains(document.getSelection()?.focusNode ?? null)
}, controller })
