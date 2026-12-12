// 图表导出序列化契约（工单 #111）：内在尺寸读取与独立 SVG 文档序列化。
// 光栅化走真实浏览器（test/browser），此处钉住纯逻辑。
// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  copyDiagram,
  diagramCopyCapabilities,
  readSvgIntrinsicSize,
  serializeDiagramSvg,
} from '../../src/webview/diagramExport'

afterEach(() => { vi.unstubAllGlobals() })

const SAMPLE =
  '<svg id="mmd-r1" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 150" ' +
  'style="max-width: 512px;"><g id="n"><rect width="300" height="150"></rect></g></svg>'

describe('readSvgIntrinsicSize', () => {
  it('明确的像素宽高是外部尺寸，内部 viewBox 的原点和比例尺不能改变复制与导出尺寸', () => {
    const viewBox = '-76.0441985 -76.0935935 607 53.5'
    for (const attrs of ['width="1214" height="107"', "height='107px' width='1214px'"]) {
      const source = `<svg viewBox="${viewBox}" ${attrs}></svg>`
      const size = readSvgIntrinsicSize(source)
      expect(size).toEqual({ w: 1214, h: 107 })
      const copy = serializeDiagramSvg(source, size)
      expect(copy).toContain('width="1214"')
      expect(copy).toContain('height="107"')
      expect(copy).toContain(`viewBox="${viewBox}"`)
    }
  })

  it('尺寸不全、相对单位、非像素单位或非正数回到根 viewBox，不借用子图尺寸', () => {
    for (const attrs of ['width="100%" height="200"', 'width="32pt" height="16pt"', 'width="12"', 'width="0" height="20"']) {
      expect(readSvgIntrinsicSize(`<svg ${attrs} viewBox="0 0 300 150"></svg>`)).toEqual({ w: 300, h: 150 })
    }
    expect(readSvgIntrinsicSize('<svg><svg viewBox="0 0 240 80"/></svg>')).toBeNull()
  })

  it('没有明确尺寸时读取 viewBox', () => {
    expect(readSvgIntrinsicSize(SAMPLE)).toEqual({ w: 300, h: 150 })
  })

  it('无 viewBox 时回退 width/height 属性', () => {
    expect(readSvgIntrinsicSize('<svg width="120.5" height="60"></svg>')).toEqual({ w: 120.5, h: 60 })
  })

  it('无可读尺寸返回 null', () => {
    expect(readSvgIntrinsicSize('<svg></svg>')).toBeNull()
  })
})

describe('serializeDiagramSvg', () => {
  it('剥 max-width、按内在尺寸固化 width/height、保留根 id 与命名空间', () => {
    const out = serializeDiagramSvg(SAMPLE, { w: 300, h: 150 })
    expect(out).toContain('width="300"')
    expect(out).toContain('height="150"')
    expect(out).not.toContain('max-width')
    // 根 id 保留：mermaid 内嵌 <style> 以 #id 前缀选择，剥除即失色
    expect(out).toContain('id="mmd-r1"')
    expect(out).toContain('xmlns="http://www.w3.org/2000/svg"')
  })

  it('无内在尺寸时按 960×540 兜底', () => {
    const out = serializeDiagramSvg('<svg id="a"></svg>', null)
    expect(out).toContain('width="960"')
    expect(out).toContain('height="540"')
  })
})

describe('图形剪贴板（#805）', () => {
  it('剪贴板声明不支持 PNG 时不显示图片操作，SVG 仍可用', () => {
    vi.stubGlobal('navigator', { clipboard: { write: vi.fn(), writeText: vi.fn() } })
    vi.stubGlobal('ClipboardItem', class { static supports() { return false } })
    expect(diagramCopyCapabilities()).toEqual({ image: false, svg: true })
  })

  it('无效产物、过期来源都不污染剪贴板', async () => {
    const writeText = vi.fn()
    vi.stubGlobal('navigator', { clipboard: { writeText } })
    expect(await copyDiagram('svg', 'not an SVG', null, () => true)).toBe(false)
    expect(await copyDiagram('svg', SAMPLE, null, () => false)).toBe(false)
    expect(writeText).not.toHaveBeenCalled()
  })
})
