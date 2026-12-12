// 安装、检查和打开目录都在同一执行宿主的存储根下进行。
import * as vscode from 'vscode'
import { watch, type FSWatcher } from 'node:fs'
import { lstat, readdir } from 'node:fs/promises'
import { dirname, isAbsolute, join } from 'node:path'
import { hostname, platform } from 'node:os'
import type { AddonResourceManifest } from '../shared/addonRuntimeResources'
import { t } from '../shared/i18n'
import { formatAddonDisplayName, formatHostLabel } from '../shared/permissions'
import { AddonResourceSession, type ResourcePreferences } from './addons/addonRuntimeResources'
import { currentRemoteName, resolveAddonDisplayName } from './permissionWiring'
import { MAX_RESOURCE_ZIP_BYTES } from './runtimeResourceZip'
import { fetchResourceBytes, type RuntimeResourcePort, type RuntimeResourceTask } from './runtimeResourceService'

/** 用户可直接复制到的目录：受信名称也不能沿链接越界。逐段检查而非只看末端。 */
async function checkPath(root: string, relative: string, size?: number | 'absent'): Promise<void> {
  const segments = relative.split('/')
  let path = root
  for (const [i, segment] of segments.entries()) {
    path = join(path, segment)
    const info = await lstat(path).catch(error => {
      if (error.code === 'ENOENT') return undefined
      throw error
    })
    if (!info) return
    const file = size !== undefined && i === segments.length - 1
    if (file ? !info.isFile() || info.nlink !== 1 || info.size !== size : !info.isDirectory()) {
      throw new Error('unexpected resource entry')
    }
  }
}

/** 目录按从父到子的顺序登记。核验和监听共用这份清单边界。 */
function manifestChildren(path: string, files: AddonResourceManifest['files']) {
  const children = new Map<string, Set<string>>()
  for (const file of files) {
    let parent = path
    for (const segment of file.name.split('/')) {
      if (!children.has(parent)) children.set(parent, new Set())
      children.get(parent)!.add(segment)
      parent += '/' + segment
    }
  }
  return children
}

/** 内置与组件资源共用目录准入；检查执行机文件，读写仍沿用原存储 URI。 */
export function createRuntimeResourcePort(root: vscode.Uri): RuntimeResourcePort {
  const uri = (relative: string) => vscode.Uri.joinPath(root, ...relative.split('/'))
  const fs = vscode.workspace.fs
  const check = (path: string, size?: number | 'absent') => checkPath(root.fsPath, path, size)
  return {
    fetchBytes: fetchResourceBytes,
    async inspect(path, files, mode) {
      // 仅遍历清单列出的目录，未声明项（包括额外目录或可执行文件）使整包失效。
      const children = manifestChildren(path, files)
      for (const [dir, expected] of children) {
        await check(dir)
        const entries = await readdir(uri(dir).fsPath, { withFileTypes: true }).catch(error => {
          if (mode === 'repair' && error.code === 'ENOENT') return []
          throw error
        })
        if ((mode !== 'repair' && entries.length !== expected.size) || entries.some(entry =>
          !expected.has(entry.name) || (children.has(dir + '/' + entry.name) ? !entry.isDirectory() : !entry.isFile()))) {
          throw new Error('resource directory does not match manifest')
        }
      }
    },
    async stat(path) {
      await check(path)
      try {
        await fs.stat(uri(path))
        return true
      } catch (error) {
        if ((error as { code?: string }).code === 'FileNotFound') return false
        throw error
      }
    },
    async read(path, size) {
      await check(path, size)
      return fs.readFile(uri(path))
    },
    async write(path, bytes) {
      // 写入只发生在独占暂存区；任何已存在的普通文件或链接一律拒绝。
      await check(path, 'absent')
      await fs.writeFile(uri(path), bytes)
    },
    async mkdirp(path) {
      await check(path)
      await fs.createDirectory(uri(path))
    },
    async rmdir(path) {
      await check(path)
      try {
        await fs.delete(uri(path), { recursive: true, useTrash: false })
      } catch (error) {
        // stat 与 delete 间目标消失等同清理完成。
        if ((error as { code?: string }).code !== 'FileNotFound') throw error
      }
    },
    async rename(from, to) {
      await check(from)
      await check(to)
      await fs.rename(uri(from), uri(to), { overwrite: false })
    },
    async reveal(path) {
      await check(path)
      await vscode.commands.executeCommand<void>('revealFileInOS', uri(path))
    },
  }
}

/** 复制、改写与删除均合并到同一轮复核；释放监听时也撤销待执行的复核。 */
export function watchRuntimeResources(directory: string, changed: () => void, manifests: readonly AddonResourceManifest[] = []) {
  const watcher = vscode.workspace.createFileSystemWatcher(new vscode.RelativePattern(vscode.Uri.file(directory), '**/*'))
  let timer: ReturnType<typeof setTimeout> | undefined
  const schedule = () => {
    clearTimeout(timer)
    timer = setTimeout(changed, 150)
  }
  watcher.onDidCreate(schedule)
  watcher.onDidChange(schedule)
  watcher.onDidDelete(schedule)
  // Windows 打开的子目录句柄会阻止整版目录改名，沿用原递归监听。
  const nested = manifests.length && platform() === 'linux'
    ? watchManifestDirectories(directory, manifests, schedule) : undefined
  return {
    refresh: nested?.refresh,
    dispose() {
      clearTimeout(timer)
      watcher.dispose()
      nested?.dispose()
    },
  }
}

/** VS Code 1.82.3 的 Linux 递归监听可能只看到第一层创建，漏掉同时建好的
 *  版本目录及后续写入。按清单从父到子补非递归监听，不枚举或跟随未知路径。 */
function watchManifestDirectories(directory: string, manifests: readonly AddonResourceManifest[], schedule: () => void) {
  const paths = new Set<string>()
  for (const { resource, version, files } of manifests) {
    paths.add(directory)
    paths.add(join(directory, resource))
    for (const path of manifestChildren(resource + '/' + version, files).keys()) paths.add(join(directory, path))
  }
  const direct = new Map<string, { handle: FSWatcher; dev: number; ino: number }>()
  let generation = 0
  async function directoryInfo(path: string) {
    const info = await lstat(path).catch(() => undefined)
    return info?.isDirectory() ? info : undefined
  }
  async function refresh() {
    const current = ++generation
    const present = new Set<string>()
    // runtime-resources 本身也可能被替换成链接。只核对这一级，不监听其他组件。
    const container = dirname(directory)
    if (await directoryInfo(container)) present.add(container)
    for (const path of paths) {
      const info = present.has(dirname(path)) ? await directoryInfo(path) : undefined
      if (current !== generation) return
      const old = direct.get(path)
      if (info) {
        present.add(path)
        // 同名替换后旧句柄仍监听原 inode。
        if (old?.dev === info.dev && old.ino === info.ino) continue
      }
      old?.handle.close()
      direct.delete(path)
      if (!info) continue
      try {
        const handle = watch(path, schedule)
        direct.set(path, { handle, dev: info.dev, ino: info.ino })
        handle.on('error', () => {
          if (direct.get(path)?.handle !== handle) return
          handle.close()
          direct.delete(path)
        })
      } catch { /* 目录已移走或宿主不支持原生监听时，仍保留 VS Code 监听和本轮核验。 */ }
    }
  }
  return {
    refresh,
    dispose() {
      generation++
      for (const { handle } of direct.values()) handle.close()
      direct.clear()
    },
  }
}

/** 根和首选版本随执行机保存；不接工作区参数、设置同步或迁移包。 */
export function createAddonResourceSession(
  context: vscode.ExtensionContext, addonId: string, fault: (error: unknown) => void,
): AddonResourceSession {
  const host = hostname()
  const remote = Boolean(currentRemoteName())
  const key = `vsidian.runtimeResources.${remote ? 'remote' : 'local'}.${host}.${addonId}`
  const hostLabel = () => formatHostLabel(host, currentRemoteName())
  const addonLabel = () => formatAddonDisplayName(addonId, resolveAddonDisplayName(addonId))
  const zipFilters = () => ({ [t('host.runtimeZip')]: ['zip'] })
  // 1.82.3 本地存储可为 vscode-userdata:，选择器返回 file:。SSH 扩展宿主也把远端
  // 文件映射为 file:，客户端路径则为 vscode-local:，不能把后者交给远端文件系统。
  const storage = context.globalStorageUri
  const fileAuthority = storage.scheme === 'file' ? storage.authority : ''
  const remoteAuthority = remote
    ? [storage, context.extensionUri].find(uri => uri.scheme === 'vscode-remote')?.authority
    : undefined
  const local = (uri: vscode.Uri) => {
    const sameHost = uri.scheme === 'file' ? uri.authority === fileAuthority
      : uri.scheme === 'vscode-remote' && !!remoteAuthority && uri.authority === remoteAuthority
    if (!sameHost || !isAbsolute(uri.fsPath)) {
      throw new Error('resource location is not on execution host')
    }
    return uri
  }
  return new AddonResourceSession(addonId, {
    host, remote, defaultRoot: context.globalStorageUri.fsPath,
    preferences: context.globalState.get<ResourcePreferences>(key) ?? {},
    save: value => context.globalState.update(key, value),
    storage: root => createRuntimeResourcePort(vscode.Uri.file(root)),
    watch: watchRuntimeResources,
    async chooseDirectory() {
      const [uri] = await vscode.window.showOpenDialog({
        title: t('host.runtimeFolder', { addon: addonLabel(), host: hostLabel() }), canSelectFiles: false, canSelectFolders: true,
      }) ?? []
      return uri ? local(uri).fsPath : undefined
    },
    async readZip(signal) {
      const [uri] = await vscode.window.showOpenDialog({
        title: t('host.runtimeImport', { addon: addonLabel(), host: hostLabel() }), canSelectFiles: true, canSelectFolders: false, filters: zipFilters(),
      }) ?? []
      if (!uri) return undefined
      signal.throwIfAborted()
      const info = await lstat(local(uri).fsPath)
      if (!info.isFile() || info.size > MAX_RESOURCE_ZIP_BYTES) throw new Error('invalid resource archive')
      signal.throwIfAborted()
      return vscode.workspace.fs.readFile(uri)
    },
    async writeZip(bytes, signal) {
      const uri = await vscode.window.showSaveDialog({ title: t('host.runtimeExport', { addon: addonLabel(), host: hostLabel() }), filters: zipFilters() })
      if (!uri) return false
      signal.throwIfAborted()
      await vscode.workspace.fs.writeFile(local(uri), bytes)
      return true
    },
    async confirmRemoval({ resource, version }) {
      const confirm = t('host.runtimeRemove')
      return await vscode.window.showWarningMessage(
        t('host.runtimeConfirm', { addon: addonLabel(), resource, version, host: hostLabel() }), { modal: true }, confirm,
      ) === confirm
    },
  }, fault)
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
