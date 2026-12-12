// Live Preview 拖选期间光标静止仅滚动屏幕时的选区跟随与干净单击守卫：
//
// 根因：CodeMirror 6（6.43.13）的 MouseSelection 仅在 mousemove 与边缘自动滚动
// 定时器里重算选区；按住左键保持指针静止、仅通过滚轮/触控板或键盘滚动时不会
// 派发 mousemove，选区停留在滚动前的位置直到下次挪动光标才刷新。
//
// 本模块收口 Live 侧全部协同：
// - liveDragScrollSelection：挂在 LiveInstance 与 frontmatterPopover 的 CM6 扩展
//   组中。借 DOMObserver.onScroll 驱动的 eventObservers.scroll，在其同步
//   view.measure() 完成视口与 DOM 更新后的同帧微任务里重算选区：先询问
//   tableRegionSelection（长表内跨格矩形拖选继续接管，滚回首格或滚出表格时
//   无缝交回 CM6），再触发 MouseSelection.select(lastEvent)——完整保留单/双/
//   三击粒度、Shift 扩选、Alt 多光标、表格格选与附加组件自定义
//   mouseSelectionStyle，且在 dragging !== false（已有选区内按住或拖放中）或
//   窗口失焦（blur）后不干预。
// - LivePointerPress / captureLivePointerPress / isCleanLivePointerClick：
//   供表格单击归位（clampGridCellPointer）与渲染链接单击（liveLinks）共用的
//   按下快照与干净单击判定，统一覆盖指针位移、滚动位移与滚选代次。
import { EditorView, ViewPlugin } from '@codemirror/view'

/** CM6 6.43.13 内部 MouseSelection 的最小访问面（升级时由 dragScrollSelection
 *  单测与浏览器回归共同钉住）。dragging 语义：false = 常规拖选；null = 按在
 *  已有主选区内等待确认点击或拖放；true = 正在拖放已选文本。 */
interface InternalMouseSelection {
  readonly dragging: boolean | null
  lastEvent: MouseEvent
  select(event: MouseEvent): void
}

interface InternalEditorView {
  readonly inputState?: {
    readonly mouseSelection?: InternalMouseSelection | null
  }
}

type TableRegionScrollSync = (x: number, y: number) => boolean

const tableRegionScrollHandlers = new WeakMap<EditorView, TableRegionScrollSync>()
const dragScrollGenerations = new WeakMap<EditorView, number>()

/** 按下快照：打包指针坐标、滚动容器位置与滚选代次，供 mouseup 区分原地单击与静止滚选。 */
export interface LivePointerPress {
  readonly x: number
  readonly y: number
  readonly scrollTop: number
  readonly scrollLeft: number
  readonly dragScrollGen: number
}

function dragScrollGeneration(view: EditorView): number {
  return dragScrollGenerations.get(view) ?? 0
}

function bumpDragScrollGeneration(view: EditorView): void {
  dragScrollGenerations.set(view, (dragScrollGenerations.get(view) ?? 0) + 1)
}

export function captureLivePointerPress(
  view: EditorView,
  event: { clientX: number; clientY: number },
): LivePointerPress {
  return {
    x: event.clientX,
    y: event.clientY,
    scrollTop: view.scrollDOM.scrollTop,
    scrollLeft: view.scrollDOM.scrollLeft,
    dragScrollGen: dragScrollGeneration(view),
  }
}

/** 判定按下→抬起是否仍为干净的原地单击（未越过拖动阈值、未滚动且未发生滚屏选区延伸）。 */
export function isCleanLivePointerClick(
  view: EditorView,
  press: LivePointerPress | null,
  event: { clientX: number; clientY: number },
  slopPx = 5,
): boolean {
  if (!press) return false
  if (dragScrollGeneration(view) !== press.dragScrollGen) return false
  if (Math.abs(view.scrollDOM.scrollTop - press.scrollTop) > 1 ||
      Math.abs(view.scrollDOM.scrollLeft - press.scrollLeft) > 1) return false
  return Math.hypot(event.clientX - press.x, event.clientY - press.y) <= slopPx
}

/** 由 tableRegionSelection 在插件生命周期内登记，使滚屏跟随与跨格矩形拖选
 *  按确定顺序协同，不依赖 document capture 监听注册先后。 */
export function registerTableRegionScrollSync(view: EditorView, sync: TableRegionScrollSync): void {
  tableRegionScrollHandlers.set(view, sync)
}

export function unregisterTableRegionScrollSync(view: EditorView): void {
  tableRegionScrollHandlers.delete(view)
}

function activeMouseSelection(view: EditorView): InternalMouseSelection | null {
  const ms = (view as unknown as InternalEditorView).inputState?.mouseSelection
  return ms && ms.dragging === false && typeof ms.select === 'function' ? ms : null
}

/** Live Preview 拖选滚屏跟随扩展：须装配在 tableEditing 之前，使 capture 阶段
 *  指针坐标记录早于 tableRegionSelection 的 mousemove 截断。 */
export const liveDragScrollSelection = ViewPlugin.fromClass(class {
  private tracked: InternalMouseSelection | null = null
  private aborted: InternalMouseSelection | null = null
  private lastEvent: MouseEvent | null = null
  private scrollPending = false
  private destroyed = false

  constructor(private readonly view: EditorView) {
    const doc = view.contentDOM.ownerDocument
    const win = doc.defaultView
    doc.addEventListener('pointermove', this.onMove, { capture: true })
    doc.addEventListener('mousemove', this.onMove, { capture: true })
    doc.addEventListener('pointerup', this.onEnd, { capture: true })
    doc.addEventListener('mouseup', this.onEnd, { capture: true })
    doc.addEventListener('pointercancel', this.onEnd, { capture: true })
    win?.addEventListener('blur', this.onBlur)
  }

  destroy(): void {
    this.destroyed = true
    this.tracked = null
    this.aborted = null
    this.lastEvent = null
    const doc = this.view.contentDOM.ownerDocument
    const win = doc.defaultView
    doc.removeEventListener('pointermove', this.onMove, { capture: true })
    doc.removeEventListener('mousemove', this.onMove, { capture: true })
    doc.removeEventListener('pointerup', this.onEnd, { capture: true })
    doc.removeEventListener('mouseup', this.onEnd, { capture: true })
    doc.removeEventListener('pointercancel', this.onEnd, { capture: true })
    win?.removeEventListener('blur', this.onBlur)
  }

  private readonly onMove = (event: MouseEvent): void => {
    const ms = activeMouseSelection(this.view)
    if (!ms || ms === this.aborted || (event.buttons & 1) === 0) {
      this.tracked = null
      this.lastEvent = null
      return
    }
    this.tracked = ms
    this.lastEvent = event
  }

  private readonly onEnd = (): void => {
    this.tracked = null
    this.aborted = null
    this.lastEvent = null
  }

  private readonly onBlur = (): void => {
    // 按住拖选期间窗口失焦（例如拖至 webview 外部松手）时标记当前 MouseSelection
    // 为已中止，避免未再收到 mousemove 就直接滚轮时沿残留 lastEvent 误扩选区。
    const ms = activeMouseSelection(this.view)
    if (ms) this.aborted = ms
    this.tracked = null
    this.lastEvent = null
  }

  scheduleScrollSync(): void {
    if (this.destroyed || this.scrollPending) return
    const current = activeMouseSelection(this.view)
    if (!current || current === this.aborted) return
    this.scrollPending = true
    // CM6 的 DOMObserver.onScroll 先派发 eventObservers.scroll，再同步执行
    // view.measure() 更新视口与 DOM；微任务恰落在 measure 之后、下一帧绘制之前。
    queueMicrotask(() => {
      this.scrollPending = false
      if (this.destroyed || !this.view.dom.isConnected) return
      const ms = activeMouseSelection(this.view)
      if (!ms || ms === this.aborted) {
        this.tracked = null
        this.lastEvent = null
        return
      }
      if (this.tracked !== ms) {
        this.tracked = ms
        this.lastEvent = ms.lastEvent
      }
      const event = this.lastEvent ?? ms.lastEvent
      if (!event) return
      if (tableRegionScrollHandlers.get(this.view)?.(event.clientX, event.clientY)) {
        bumpDragScrollGeneration(this.view)
        return
      }
      ms.lastEvent = event
      const prevSel = this.view.state.selection
      ms.select(event)
      if (!this.view.state.selection.eq(prevSel)) {
        bumpDragScrollGeneration(this.view)
      }
    })
  }
}, {
  eventObservers: {
    scroll() {
      this.scheduleScrollSync()
    },
  },
})
