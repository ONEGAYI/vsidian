// jieba-wasm 资源的 vscode 层装配（#239）：globalStorage 文件端口
// （vscode.workspace.fs）+ 宿主侧 fetch（Node 18 全局 fetch——Remote SSH
// 场景在远程机执行下载）+ 逐面板资源 URI 构造（asWebviewUri 前缀面板
// 私有）+ 状态广播与用户通知（i18n）。服务纯逻辑在
// host/jiebaResourceService（端口注入，单测覆盖）。#630 起端口另含
// 本地离线包读取面（statExternal/readExternal，Uri.file 绝对路径）；
// #631 打开资源目录走 revealFileInOS（cssSnippetWiring 同款）。
import * as vscode from 'vscode'
import { JIEBA_MANIFEST_FILES, type JiebaSourceMode } from '../shared/jiebaManifest'
import { JIEBA_INSTALL_DIR, JiebaResourceService, type JiebaResourcePort, type JiebaResourceState } from './jiebaResourceService'
import { createRuntimeResourcePort, withResourceProgress } from './runtimeResourceWiring'
import { WORD_SEGMENT_SOURCE_KEY, JIEBA_CUSTOM_URL_KEY, JIEBA_LOCAL_PATH_KEY } from '../shared/settings'
import type { SettingsService } from './settingsService'
import { t } from '../shared/i18n'

export interface JiebaWiring {
  service: JiebaResourceService
  download(): Thenable<void>
  /** wordSegment.state 消息载荷（逐 webview 构造资源 URI；installed 时
   *  才携带 resources——加载入口 js 与 wasm 两文件的 webview 资源 URI） */
  stateFor(webview: Pick<vscode.Webview, 'asWebviewUri'>): JiebaResourceState & {
    resources: { js: string; wasm: string } | null
  }
  /** #631 在系统文件管理器中打开版本目录（installed 时设置页按钮触发；
   *  未安装时目录不存在，静默忽略——按钮侧已禁用，此为兜底） */
  openInstallDirectory(): void
}

export function createJiebaWiring(
  context: vscode.ExtensionContext,
  settingsService: SettingsService,
): JiebaWiring {
  const root = context.globalStorageUri
  const port: JiebaResourcePort = {
    ...createRuntimeResourcePort(root),
    async statExternal(path) {
      try {
        const info = await vscode.workspace.fs.stat(vscode.Uri.file(path))
        return {
          kind: (info.type & vscode.FileType.Directory) !== 0 ? 'directory' as const : 'file' as const,
          size: info.size,
        }
      } catch (error) {
        // 不存在归 null（服务按 not accessible 报告）；权限拒绝/卷离线等
        // 其余错误透传——install-failed 的 detail 携带底层原因（评审 C3）
        if ((error as { code?: string }).code === 'FileNotFound') return null
        throw error
      }
    },
    readExternal: async path => vscode.workspace.fs.readFile(vscode.Uri.file(path)),
  }
  const service = new JiebaResourceService(port, () => {
    const values = settingsService.getSnapshot()
    const mode = values[WORD_SEGMENT_SOURCE_KEY]
    const customUrl = values[JIEBA_CUSTOM_URL_KEY]
    const localPath = values[JIEBA_LOCAL_PATH_KEY]
    return {
      mode: (typeof mode === 'string' ? mode : 'jsdelivr') as JiebaSourceMode,
      customUrl: typeof customUrl === 'string' ? customUrl : '',
      localPath: typeof localPath === 'string' ? localPath : '',
    }
  })
  // 状态变化 → 用户通知（成功 info / 失败 warning；面板与设置页的状态
  // 推送由消费方经 onStateChanged 各自接线——通知不替代状态推送）
  service.onStateChanged(() => {
    const { notice, installed } = service.getState()
    if (!notice) return
    if (notice.kind === 'downloaded') {
      void vscode.window.showInformationMessage(
        t('host.jiebaDownloaded', { version: notice.version }))
    } else if (notice.kind === 'installed') {
      void vscode.window.showInformationMessage(
        t('host.jiebaInstalled', { version: notice.version }))
    } else if (notice.kind === 'install-failed' || notice.kind === 'download-failed') {
      const key = notice.kind === 'install-failed' ? 'host.jiebaInstallFailed' : 'host.jiebaDownloadFailed'
      void vscode.window.showWarningMessage(t(key, {
        detail: notice.detail,
        fallback: t(installed ? 'host.jiebaKept' : 'host.jiebaBuiltin'),
      }))
    } else if (notice.kind === 'deleted') {
      void vscode.window.showInformationMessage(t('host.jiebaDeleted'))
    } else if (notice.kind === 'delete-failed') {
      void vscode.window.showWarningMessage(
        t('host.jiebaDeleteFailed', { detail: notice.detail }))
    } else if (notice.kind === 'load-failed') {
      void vscode.window.showWarningMessage(
        t('host.jiebaLoadFailed', { detail: notice.detail ?? '' }))
    }
  })
  // 启动校验（不阻塞激活；篡改/损坏 → installed=false，引擎走 builtin）
  void service.verifyInstalled()
  return {
    service,
    download: () => withResourceProgress(t('wordSegment.resourceLabel'), task => service.download(task)),
    openInstallDirectory() {
      void service.openInstallDirectory().catch(error => {
        void vscode.window.showWarningMessage(t('host.jiebaOpenFailed', { detail: String(error) }))
      })
    },
    stateFor(webview) {
      const state = service.getState()
      let resources: { js: string; wasm: string } | null = null
      if (state.installed) {
        const byName = new Map(JIEBA_MANIFEST_FILES.map((file) => [file.name, file]))
        const js = byName.get('jieba_rs_wasm.js')
        const wasm = byName.get('jieba_rs_wasm_bg.wasm')
        if (js && wasm) {
          resources = {
            js: webview.asWebviewUri(vscode.Uri.joinPath(root, JIEBA_INSTALL_DIR, js.name)).toString(),
            wasm: webview.asWebviewUri(vscode.Uri.joinPath(root, JIEBA_INSTALL_DIR, wasm.name)).toString(),
          }
        }
      }
      return { ...state, resources }
    },
  }
}
