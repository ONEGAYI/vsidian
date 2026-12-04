// 浏览器夹具共享的嵌入卡最小宿主应答（#569 文档样式夹具同款机制，抽成共享
// 以免逐个夹具复制）：hover.request 应答目标全文、refEdit 族应答绑定与 init
// 推送——卡片内部的 Live 实例由 EmbedCardManager 经这条链路装载。
// 回包须由调用方经微任务延迟（真实 postMessage 异步往返，同步回包会在出站栈内重入）。
import type { WebviewSyncController } from '../../src/webview/syncController'
import type { WebviewToHost } from '../../src/shared/protocol'

export interface FakeEmbedTarget {
  fsPath: string
  text: string
  version: number
}

/** 构造一份嵌入目标（Windows 形态的 fsPath——refEdit 绑定链按它回查） */
export function fakeEmbedTarget(fileName: string, text: string, version = 2): FakeEmbedTarget {
  return { fsPath: `D:\\notes\\${fileName}.md`, text, version }
}

/** 伪造宿主对嵌入装载链的最小应答；其余宿主面（编辑回包/保存等）静默 */
export function handleFakeEmbedHost(
  controller: WebviewSyncController,
  targets: ReadonlyMap<string, FakeEmbedTarget>,
  message: WebviewToHost,
): void {
  switch (message.kind) {
    case 'hover.request': {
      const target = targets.get(message.target)
      if (!target) {
        controller.handleHostMessage({
          kind: 'hover.result', reqId: message.reqId, instanceId: message.instanceId,
          ok: false, reason: 'not-found',
        })
        return
      }
      controller.handleHostMessage({
        kind: 'hover.result',
        reqId: message.reqId,
        instanceId: message.instanceId,
        ok: true,
        target: { fsPath: target.fsPath, relPath: `${message.target}.md` },
        version: target.version,
        text: target.text,
        range: { start: 0, end: target.text.length },
        scope: { kind: 'full' },
        depth: 1,
        expansionPath: [],
        sourceLeaseId: `fake-embed-src-${message.reqId}`,
      })
      return
    }
    case 'refEdit.bind': {
      const target = [...targets.values()].find((t) => t.fsPath === message.fsPath) ??
        targets.get(message.occurrence ?? '')
      if (!target) {
        return
      }
      const portId = `port-${message.reqId}`
      const docUri = `file:///d%3A/notes/${encodeURIComponent(target.fsPath.split(/[\\/]/).pop() ?? 'b')}`
      controller.handleHostMessage({
        kind: 'refEdit.bound', reqId: message.reqId, ok: true,
        portId, fsPath: target.fsPath,
        docUri,
        version: target.version, dirty: false,
      })
      // ready 握手的 init 推送（会话全文本——生产宿主同款）
      controller.handleHostMessage({
        kind: 'refEdit.push', portId, fsPath: target.fsPath,
        message: {
          kind: 'init', sessionId: portId,
          docUri,
          version: target.version, text: target.text,
        } as never,
      })
      return
    }
    default:
      return
  }
}
