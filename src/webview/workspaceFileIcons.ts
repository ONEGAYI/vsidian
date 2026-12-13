import theme from '../../media/great-icons/theme.json'
import type { WorkspaceFileEntry } from '../shared/protocol'

const index = (entries: Record<string, string>) =>
  new Map(Object.entries(entries).map(([name, id]) => [name.toLowerCase(), id]))
const names = index(theme.fileNames)
const extensions = index(theme.fileExtensions)
const folders = index(theme.folderNames)
const expandedFolders = index(theme.folderNamesExpanded)
extensions.set('excalidraw.md', '_f_excalidraw')
extensions.set('canvas', '_f_graphviz')
extensions.set('base', '_f_database')

function fileIcon(name: string): string {
  const exact = names.get(name)
  if (exact) return exact
  // 文件名优先，再从最长复合后缀开始（如 .excalidraw.svg 不能被 .svg 抢走）。
  for (let dot = name.indexOf('.'); dot >= 0; dot = name.indexOf('.', dot + 1)) {
    const match = extensions.get(name.slice(dot + 1))
    if (match) return match
  }
  return theme.file
}

export function paintFileIcon(image: HTMLImageElement, name: string, kind?: WorkspaceFileEntry['kind'], expanded = false): void {
  const lower = name.toLowerCase()
  const folder = expanded ? theme.folderExpanded : theme.folder
  let id: string
  if (kind === 'root') id = expanded ? theme.rootFolderExpanded : theme.rootFolder
  else if (kind === 'folder') id = (expanded ? expandedFolders : folders).get(lower) ?? folder
  else id = fileIcon(lower)
  // 上游 2.1.125 的 conf/config/configs 关联没有对应资源。
  if (!Object.hasOwn(theme.iconDefinitions, id)) id = kind === 'folder' ? folder : theme.file
  if (image.dataset.icon === id) return
  image.dataset.icon = id
  image.src = theme.iconDefinitions[id as keyof typeof theme.iconDefinitions]
}
