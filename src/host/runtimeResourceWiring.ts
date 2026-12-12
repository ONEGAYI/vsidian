// 安装、检查和打开目录都在同一执行宿主的存储根下进行。
import * as vscode from 'vscode'
import { fetchResourceBytes, type RuntimeResourcePort, type RuntimeResourceTask } from './runtimeResourceService'

export function createRuntimeResourcePort(root: vscode.Uri): RuntimeResourcePort {
  const uri = (relative: string) => vscode.Uri.joinPath(root, ...relative.split('/'))
  const fs = vscode.workspace.fs
  return {
    fetchBytes: fetchResourceBytes,
    async stat(path) {
      try {
        await fs.stat(uri(path))
        return true
      } catch (error) {
        if ((error as { code?: string }).code === 'FileNotFound') return false
        throw error
      }
    },
    read: async path => fs.readFile(uri(path)),
    write: (path, bytes) => fs.writeFile(uri(path), bytes),
    mkdirp: path => fs.createDirectory(uri(path)),
    async rmdir(path) {
      try {
        await fs.delete(uri(path), { recursive: true, useTrash: false })
      } catch (error) {
        // stat 与 delete 间目标消失等同清理完成。
        if ((error as { code?: string }).code !== 'FileNotFound') throw error
      }
    },
    rename: (from, to) => fs.rename(uri(from), uri(to), { overwrite: false }),
    reveal: path => vscode.commands.executeCommand<void>('revealFileInOS', uri(path)),
  }
}

export function withResourceProgress<T>(
  title: string, work: (task: RuntimeResourceTask) => Promise<T>,
): Thenable<T> {
  return vscode.window.withProgress({
    location: vscode.ProgressLocation.Notification, title, cancellable: true,
  }, async (progress, token) => {
    const controller = new AbortController()
    const cancellation = token.onCancellationRequested(() => controller.abort())
    try {
      if (token.isCancellationRequested) controller.abort()
      return await work({
        signal: controller.signal,
        onProgress: ({ completed, total }) => {
          progress.report({ increment: 100 / total, message: `${completed}/${total}` })
        },
      })
    } finally {
      cancellation.dispose()
    }
  })
}
