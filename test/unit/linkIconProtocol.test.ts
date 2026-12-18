// 链接前置图标协议契约：消息类型运行时守卫、安全图标 data URI 边界、
// refEdit.push / refEdit.message 信封白名单与 sourceDocUri 可选字段。
import { describe, expect, it } from 'vitest'
import {
  isHostToWebview,
  isWebviewToHost,
  type HostToWebview,
  type WebviewToHost,
} from '../../src/shared/protocol'
import {
  isRefEditClientMessage,
  wrapRefEditPush,
} from '../../src/host/refEditPorts'

const SVG_DATA = `data:image/svg+xml;base64,${Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>').toString('base64')}`
const PNG_DATA = `data:image/png;base64,${Buffer.from('89504e470d0a1a0a', 'hex').toString('base64')}`

const webRequest: WebviewToHost = {
  kind: 'linkIcon.web.resolve', sessionId: 's', docUri: 'file:///a.md', reqId: 1, url: 'https://example.com',
}
const localRequest: WebviewToHost = {
  kind: 'linkIcon.local.resolve', sessionId: 's', docUri: 'file:///a.md', reqId: 2, href: '笔记', wikilink: true,
}
const sourcedLocal: WebviewToHost = {
  kind: 'linkIcon.local.resolve', sessionId: 's', docUri: 'file:///a.md', reqId: 3, href: '目录', sourceDocUri: 'C:\\notes\\B.md',
}
const webOk: HostToWebview = { kind: 'linkIcon.web.result', reqId: 1, ok: true, iconSrc: SVG_DATA }
const webFail: HostToWebview = { kind: 'linkIcon.web.result', reqId: 1, ok: false }
const localOk: HostToWebview = { kind: 'linkIcon.local.result', reqId: 2, ok: true, targetKind: 'dir', name: '第二关' }
const localFile: HostToWebview = { kind: 'linkIcon.local.result', reqId: 3, ok: true, targetKind: 'file', name: '第二关.md' }
const localFail: HostToWebview = { kind: 'linkIcon.local.result', reqId: 4, ok: false }

describe('链接图标协议消息守卫', () => {
  it('接受合法请求与结果形态', () => {
    expect(isWebviewToHost(webRequest)).toBe(true)
    expect(isWebviewToHost(localRequest)).toBe(true)
    expect(isWebviewToHost(sourcedLocal)).toBe(true)
    expect(isHostToWebview(webOk)).toBe(true)
    expect(isHostToWebview(webFail)).toBe(true)
    expect(isHostToWebview(localOk)).toBe(true)
    expect(isHostToWebview(localFile)).toBe(true)
    expect(isHostToWebview(localFail)).toBe(true)
  })

  it('网络请求：reqId 必须为正整数，url 非空有界，可选 theme 仅限 light/dark', () => {
    expect(isWebviewToHost({ ...webRequest, theme: 'dark' })).toBe(true)
    expect(isWebviewToHost({ ...webRequest, theme: 'light' })).toBe(true)
    expect(isWebviewToHost({ ...webRequest, theme: 'auto' })).toBe(false)
    expect(isWebviewToHost({ ...webRequest, reqId: 0 })).toBe(false)
    expect(isWebviewToHost({ ...webRequest, reqId: -1 })).toBe(false)
    expect(isWebviewToHost({ ...webRequest, url: '' })).toBe(false)
    expect(isWebviewToHost({ ...webRequest, url: 1 })).toBe(false)
    expect(isWebviewToHost({ ...webRequest, url: 'x'.repeat(4097) })).toBe(false)
    expect(isWebviewToHost({ ...webRequest, sessionId: 1 })).toBe(false)
    expect(isWebviewToHost({ ...webRequest, docUri: undefined })).toBe(false)
  })

  it('本地 stat 请求：href 非空、wikilink/sourceDocUri 形态受检', () => {
    expect(isWebviewToHost({ ...localRequest, href: '' })).toBe(false)
    expect(isWebviewToHost({ ...localRequest, href: 'x'.repeat(8193) })).toBe(false)
    expect(isWebviewToHost({ ...localRequest, wikilink: 'yes' })).toBe(false)
    expect(isWebviewToHost({ ...localRequest, sourceDocUri: '' })).toBe(false)
    expect(isWebviewToHost({ ...localRequest, sourceDocUri: 1 })).toBe(false)
  })

  it('结果 iconSrc 复用安全图标 data URI 校验（拒绝非白名单/超限/base64 非法）', () => {
    expect(isHostToWebview({ ...webOk, iconSrc: PNG_DATA })).toBe(true)
    expect(isHostToWebview({ ...webOk, iconSrc: 'https://example.com/icon.svg' })).toBe(false)
    expect(isHostToWebview({ ...webOk, iconSrc: 'data:image/gif;base64,AAAA' })).toBe(false)
    expect(isHostToWebview({ ...webOk, iconSrc: 'data:image/svg+xml;base64,***' })).toBe(false)
    expect(isHostToWebview({ ...webOk, iconSrc: `data:image/svg+xml;base64,${'A'.repeat(44 * 1024)}` })).toBe(false)
    expect(isHostToWebview({ ...webOk, iconSrc: 'data:image/svg+xml;base64,' })).toBe(false)
  })

  it('结果失败形态不得夹带 iconSrc / kind / name；成功形态字段必须合法', () => {
    expect(isHostToWebview({ ...webFail, iconSrc: SVG_DATA })).toBe(false)
    expect(isHostToWebview({ kind: 'linkIcon.web.result', reqId: 1, ok: 'yes' })).toBe(false)
    expect(isHostToWebview({ kind: 'linkIcon.web.result', reqId: 0, ok: false })).toBe(false)
    expect(isHostToWebview({ ...localFail, name: 'x' })).toBe(false)
    expect(isHostToWebview({ ...localFail, targetKind: 'file' })).toBe(false)
    expect(isHostToWebview({ ...localOk, targetKind: 'symlink' })).toBe(false)
    expect(isHostToWebview({ ...localOk, name: '' })).toBe(false)
    expect(isHostToWebview({ ...localOk, name: 'x'.repeat(1025) })).toBe(false)
  })

  it('view.state.paint.linkIcons 探针字段守卫（四项非负整数，缺项/负值拒收）', () => {
    const baseState = {
      kind: 'view.state',
      text: '',
      docLength: 0,
      lineCount: 1,
      renderedLines: 1,
      paint: {
        textVisible: true,
        scrollerDisplay: 'block',
        gutterUserSelect: null,
        darkTheme: false,
        caretColor: null,
        linkIcons: { visible: 3, localImages: 1, webImages: 1, webFallbacks: 1 },
      },
    }
    expect(isWebviewToHost(baseState)).toBe(true)
    expect(isWebviewToHost({
      ...baseState,
      paint: { ...baseState.paint, linkIcons: { visible: -1, localImages: 0, webImages: 0, webFallbacks: 0 } },
    })).toBe(false)
    expect(isWebviewToHost({
      ...baseState,
      paint: { ...baseState.paint, linkIcons: { visible: 1 } },
    })).toBe(false)
  })
})

describe('refEdit 端口信封白名单', () => {
  const binding = {
    portId: 'refport-1', targetUri: 'file:///b.md', fsPath: 'C:\\notes\\B.md',
    virtualSessionId: 'panel-1', panelSessionId: 's', panelDocUri: 'file:///a.md',
    occurrence: 'embed-1', lastDirty: undefined,
  }
  it('请求族可经目标编辑端口转发（嵌入内 Live）', () => {
    expect(isRefEditClientMessage(webRequest)).toBe(true)
    expect(isRefEditClientMessage(localRequest)).toBe(true)
    expect(isRefEditClientMessage(sourcedLocal)).toBe(true)
  })
  it('结果族可经 refEdit.push 定向回推', () => {
    for (const result of [webOk, webFail, localOk, localFile, localFail]) {
      expect(wrapRefEditPush(binding, result)).toEqual({
        kind: 'refEdit.push', portId: 'refport-1', fsPath: 'C:\\notes\\B.md', message: result,
      })
    }
  })
  it('refEdit.message / refEdit.push 的完整外层守卫接受新消息并拒绝畸形内层', () => {
    const message: WebviewToHost = {
      kind: 'refEdit.message', panelSessionId: 's', panelDocUri: 'file:///a.md',
      portId: 'refport-1', fsPath: 'C:\\notes\\B.md', message: webRequest,
    }
    expect(isWebviewToHost(message)).toBe(true)
    expect(isWebviewToHost({ ...message, message: { ...webRequest, url: '' } })).toBe(false)
    const push: HostToWebview = {
      kind: 'refEdit.push', portId: 'refport-1', fsPath: 'C:\\notes\\B.md', message: webOk,
    }
    expect(isHostToWebview(push)).toBe(true)
    expect(isHostToWebview({ ...push, message: { ...webOk, iconSrc: 'data:image/gif;base64,AAAA' } }))
      .toBe(false)
  })
})
