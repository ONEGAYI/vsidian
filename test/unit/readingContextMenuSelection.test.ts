// @vitest-environment jsdom
import { expect, it } from 'vitest'
import { createReadingContainer } from '../../src/webview/readingView'
import { VirtualReadingView } from '../../src/webview/readingVirtualView'

it('虚拟化回收端点后，菜单聚焦按钮上的原生复制、指针按下、Escape 均保留范围', () => {
  const root = document.body.appendChild(createReadingContainer())
  Object.defineProperty(root, 'clientHeight', { value: 160 })
  const reading = new VirtualReadingView(root, { bufferPx: 0 })
  const menu = document.body.appendChild(document.createElement('div'))
  menu.dataset.vsidianBodyMenu = 'reading'
  const button = menu.appendChild(document.createElement('button'))
  try {
    reading.setDocument(Array.from({ length: 100 }, (_, i) => 'part' + i).join('\n\n'))
    const ps = root.querySelectorAll('p')
    getSelection()!.setBaseAndExtent(ps[0]!.firstChild!, 2, ps[2]!.firstChild!, 3)
    root.scrollTop = 1800
    reading.updateNow()
    expect(reading.selectionPaint()).toBeDefined()
    expect(reading.captureSelectionCopy()?.().text).toBe('rt0\n\npart1\n\npar')
    button.focus()
    expect(document.activeElement).toBe(button)
    document.dispatchEvent(new Event('selectionchange'))
    expect(reading.selectionPaint()).toBeDefined()
    const data = new Map<string, string>()
    const event = new Event('copy', { bubbles: true, cancelable: true })
    Object.defineProperty(event, 'clipboardData', { value: { setData: data.set.bind(data) } })
    button.dispatchEvent(event)
    expect(data.get('text/plain')).toBe('rt0\n\npart1\n\npar')
    button.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0 }))
    expect(reading.selectionPaint()).toBeDefined()
    button.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'Escape' }))
    expect(reading.selectionPaint()).toBeDefined()
  } finally {
    reading.dispose()
    root.remove()
    menu.remove()
  }
})
