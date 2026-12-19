import { execFile } from 'node:child_process'
import path from 'node:path'
import { promisify } from 'node:util'

const execute = promisify(execFile)

/** 只在本地桌面宿主响应设置页显式请求。固定命令不接收搜索词，不读取字体文件。 */
export async function systemFontFamilies(): Promise<string[][]> {
  const options = { windowsHide: true, timeout: 10000, maxBuffer: 4 * 1024 * 1024, encoding: 'utf8' } as const
  let output: string
  if (process.platform === 'win32') {
    const powershell = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
    // 采用 GDI+ 字体族名而非注册表文件名。保留英文、中文及当前系统语言名称。
    const script = [
      '[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)',
      'Add-Type -AssemblyName System.Drawing',
      'foreach ($f in [System.Drawing.FontFamily]::Families) { ($f.GetName(1033), $f.GetName(2052), $f.Name) -join "," }',
    ].join('; ')
    output = (await execute(powershell, ['-NoProfile', '-NonInteractive', '-Command', script], options)).stdout
  } else if (process.platform === 'darwin') {
    const script = 'ObjC.import("AppKit"); ObjC.deepUnwrap($.NSFontManager.sharedFontManager.availableFontFamilies).join("\\n")'
    output = (await execute('/usr/bin/osascript', ['-l', 'JavaScript', '-e', script], options)).stdout
  } else if (process.platform === 'linux') {
    output = (await execute('/usr/bin/fc-list', ['--format=%{family}\\n'], options)).stdout
  } else {
    return []
  }
  const families = new Map<string, Set<string>>()
  for (const line of output.split(/\r?\n/)) {
    const names = line.split(',').map(name => name.trim()).filter(Boolean)
    if (!names.length || names[0]!.startsWith('@')) continue
    const key = names[0]!.toLowerCase()
    const family = families.get(key) ?? new Set<string>()
    for (const name of names) family.add(name)
    families.set(key, family)
  }
  return [...families.values()].map(names => [...names])
}
