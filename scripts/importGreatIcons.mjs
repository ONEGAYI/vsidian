// 离线更新：node scripts/importGreatIcons.mjs <已解包的 emmanuelbeziat.vscode-great-icons 目录>
// 保留上游映射及原始图片字节，作为按需加载的独立数据块；运行时不读取其他扩展。
import { readFile, writeFile, mkdir, copyFile } from 'node:fs/promises'
import { join } from 'node:path'

const source = process.argv[2]
if (!source) throw new Error('请指定 Great Icons 源目录')
const manifest = JSON.parse(await readFile(join(source, 'package.json'), 'utf8'))
if (manifest.publisher !== 'emmanuelbeziat' || manifest.name !== 'vscode-great-icons' || manifest.license !== 'MIT') {
  throw new Error('请复核图标集来源和许可')
}
const theme = JSON.parse(await readFile(join(source, 'icons.json'), 'utf8'))
const images = {}
for (const [id, { iconPath }] of Object.entries(theme.iconDefinitions)) {
  if (!/^\.\/icons\/(?:[\w-]+\/)*[\w.-]+\.(svg|png)$/.test(iconPath)) throw new Error(iconPath)
  const format = iconPath.endsWith('.svg') ? 'svg+xml' : 'png'
  images[id] = 'data:image/' + format + ';base64,' + (await readFile(join(source, iconPath))).toString('base64')
}
const dest = new URL('../media/great-icons/', import.meta.url)
await mkdir(dest, { recursive: true })
await copyFile(join(source, 'LICENSE.txt'), new URL('LICENSE.txt', dest))
const pack = {
  source: 'https://github.com/EmmanuelBeziat/vscode-great-icons', version: manifest.version,
  ...theme, iconDefinitions: images,
}
await writeFile(new URL('theme.json', dest), JSON.stringify(pack, null, 2) + '\n')
