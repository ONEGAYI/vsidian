// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { EditorView } from '@codemirror/view'
import { projectMinimapLines } from '../../src/shared/minimapPlan'
import { captureMinimapDom } from '../../src/webview/minimapDomCapture'
import { MinimapDomSnapshots } from '../../src/webview/minimapSnapshots'

describe('预览地图分片捕获', () => {
  afterEach(() => {
    document.body.replaceChildren()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  it('主题清空快照后，旧采样退出时不得拿省略已缓存整块的旧窗口续拍', async () => {
    const idle = vi.fn(() => 1)
    vi.stubGlobal('requestIdleCallback', idle)
    vi.stubGlobal('cancelIdleCallback', vi.fn())
    const view = new EditorView({ doc: '~~~js\nx\n~~~' })
    const snapshots = new MinimapDomSnapshots(vi.fn(), () => null, view.contentDOM, document.createElement('div'), vi.fn())
    const context = {
      view, surface: view.scrollDOM, reading: false, projection: projectMinimapLines(3, []),
      firstRow: 1, lastRow: 3, screenFrom: 1, screenTo: 3,
      columnWidth: 600, columnWidthKey: '600', bitmapWidth: 120, resizing: false,
    }
    try {
      snapshots.update({ ...context, previews: [] })
      expect(idle).toHaveBeenCalledTimes(1)
      snapshots.invalidate()
      // 让被取消任务的 finally 先于下一帧执行。
      await new Promise<void>(resolve => setImmediate(resolve))
      expect(idle).toHaveBeenCalledTimes(1)
      snapshots.update({ ...context, previews: [{ fromLine: 1, toLine: 3, complete: true }] })
      expect(idle).toHaveBeenCalledTimes(2)
    } finally {
      snapshots.dispose()
      view.destroy()
    }
  })

  it.each([
    ['横移', new DOMRect(50, 30, 100, 20)],
    ['纵移', new DOMRect(0, 188, 100, 20)],
    ['改宽', new DOMRect(0, 30, 120, 20)],
    ['改高', new DOMRect(0, 30, 100, 40)],
  ] as const)('让出空闲片后兄弟根盒%s：拒收错位图，新位置可正常取样', async (_, moved) => {
    const first = document.createElement('div'), last = document.createElement('div')
    document.body.append(first, last)
    first.getBoundingClientRect = () => new DOMRect(0, 0, 100, 20)
    let box = new DOMRect(0, 30, 100, 20)
    last.getBoundingClientRect = () => box
    const context: Partial<CanvasRenderingContext2D> = {
      scale() {}, translate() {}, save() {}, restore() {},
    }
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(context as CanvasRenderingContext2D)
    vi.stubGlobal('requestIdleCallback', (resume: IdleRequestCallback) => {
      box = moved
      resume({ didTimeout: false, timeRemaining: () => 8 })
      return 1
    })
    const capture = () => captureMinimapDom([first, last], 100, 0, new AbortController().signal)
    expect((await capture())?.status).toBe('unstable')
    expect((await capture())?.status).toBe('complete')
  })
})
