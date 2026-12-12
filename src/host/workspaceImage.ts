import * as vscode from 'vscode'
import { isFileNotFound, type ImageStatOutcome } from '../shared/imageRefresh'
import type { ImageVersionTable } from './imageVersioning'
import { appendImageVersionStamp, imageBlockReasonOf, type ImageResolution, type ImageTarget } from './linkTarget'

/** 装载与刷新共用的探测口径。目录视为缺失；断连、权限错误不冒充删除。 */
export async function statImageTarget(uri: vscode.Uri): Promise<ImageStatOutcome> {
  try {
    const stat = await vscode.workspace.fs.stat(uri)
    if ((stat.type & vscode.FileType.File) === 0) return { kind: 'missing' }
    return { kind: 'ok', mtimeMs: stat.mtime, size: stat.size }
  } catch (err) {
    return isFileNotFound(err) ? { kind: 'missing' } : { kind: 'inaccessible' }
  }
}

/** 只执行宿主已按来源分类的图片目标。被拦截的引用不得触发文件探测或资源映射。 */
export async function resolveWorkspaceImage(
  target: ImageTarget,
  webview: Pick<vscode.Webview, 'asWebviewUri'>,
  versions: ImageVersionTable,
  generation: number,
  sourceImageAlias?: (uri: vscode.Uri) => vscode.Uri | undefined,
): Promise<ImageResolution> {
  if (target.kind === 'blocked') {
    return { ok: false, reason: imageBlockReasonOf(target), detail: target.scheme ?? target.detail }
  }
  const { fsPath } = target
  const uri = vscode.Uri.file(fsPath)
  const stat = await statImageTarget(uri)
  if (stat.kind === 'missing') {
    versions.recordMissing(fsPath)
    return { ok: false, reason: 'not-found', detail: fsPath, fsPath }
  }
  if (stat.kind === 'inaccessible') {
    return { ok: false, reason: 'inaccessible', detail: fsPath, fsPath }
  }
  const { generation: observed } = versions.recordObservation(fsPath, { mtimeMs: stat.mtimeMs, size: stat.size })
  // 跨根预览别名仅替换相对图片的装载地址；版本表和失效反查始终按磁盘路径。
  const resource = target.kind === 'workspace' ? sourceImageAlias?.(uri) ?? uri : uri
  return {
    ok: true,
    // #201/#208：文件变化与会话手动刷新任一推进都换新 URI。
    src: appendImageVersionStamp(webview.asWebviewUri(resource).toString(), observed + generation),
    fsPath,
  }
}
