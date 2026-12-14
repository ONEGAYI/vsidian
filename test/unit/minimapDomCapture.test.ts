// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { captureMinimapDom } from '../../src/webview/minimapDomCapture'

describe('预览地图分片捕获', () => {
  afterEach(() => {
    document.body.replaceChildren()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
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
