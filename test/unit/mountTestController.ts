import { onTestFinished } from 'vitest'
import type { WebviewSyncController } from '../../src/webview/syncController'

/** 每次挂载独立登记，覆盖同一用例的多面板和重载。显式释放过的实例不再重复销毁。 */
export function mountTestController(
  controller: WebviewSyncController,
  ...args: Parameters<WebviewSyncController['mount']>
): void {
  onTestFinished(() => {
    if (controller.getView()) controller.dispose()
  })
  controller.mount(...args)
}
