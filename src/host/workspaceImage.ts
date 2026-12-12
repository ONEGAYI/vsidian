import * as vscode from 'vscode'
import { lstat, readlink, realpath } from 'node:fs/promises'
import * as path from 'node:path'
import { isFileNotFound, type ImageStatOutcome } from '../shared/imageRefresh'
import type { ImageVersionTable } from './imageVersioning'
import { appendImageVersionStamp, classifyImageTarget, imageBlockReasonOf, type ImageResolution, type ImageTarget, type LinkContext } from './linkTarget'

export async function imageTargetForRead(src: string, context: LinkContext): Promise<ImageTarget> {
  const target = classifyImageTarget(src, context)
  if (target.kind !== 'workspace') return target
  // 只在实际装载时做文件系统检查，索引提取仍是纯分类。先看链接自身再决定
  // 能否走下一段，避免 realpath(整条用户路径) 在拒绝之前已探测到根外文件。
  const ops = context.isWindowsHost ? path.win32 : path.posix
  const blocked = { kind: 'blocked', reason: 'escape', detail: src } as const
  try {
    const root = await realpath(context.rootDir)
    const parts = ops.relative(context.rootDir, target.fsPath).split(ops.sep)
    let current = root
    let links = 0
    while (parts.length) {
      const next = ops.join(current, parts.shift()!)
      if (!(await lstat(next)).isSymbolicLink()) {
        current = next
        continue
      }
      if (++links > 40) return blocked
      const destination = ops.resolve(current, await readlink(next))
      const rel = ops.relative(root, destination)
      if (ops.isAbsolute(rel) || rel === '..' || rel.startsWith('..' + ops.sep)) return blocked
      parts.unshift(...rel.split(ops.sep))
      current = root
    }
    return ops.relative(current, await realpath(target.fsPath)) === '' ? target : blocked
  } catch (error) {
    // 缺失仍交原 stat 三态处理，以保留后续恢复和版本反查。
    return isFileNotFound(error) ? target : blocked
  }
}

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
