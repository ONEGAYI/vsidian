import { describe, expect, it } from 'vitest'
import theme from '../../media/great-icons/theme.json'
import { iconDefinitionToDataUri, paintFileIcon, resolveFileIconId, resolveIconDataUri } from '../../src/webview/workspaceFileIcons'

type ImportGreatIconsModule = {
  normalizeSvgIcon: (rawSvg: string, id?: string) => string
  formatIconDefinition: (iconPath: string, buffer: Buffer, id?: string) => string
}

const importerUrl = new URL('../../scripts/importGreatIcons.mjs', import.meta.url).href
async function loadImporter(): Promise<ImportGreatIconsModule> {
  return (await import(importerUrl)) as ImportGreatIconsModule
}

type FakeImage = {
  dataset: Record<string, string>
  src: string
}

function fakeImage(): FakeImage {
  return { dataset: {}, src: '' }
}

const SVG_DATA_URI_PREFIX = 'data:image/svg+xml;charset=utf-8,'
const PNG_DATA_URI_PREFIX = 'data:image/png;base64,'
const SVG_BASE64_PREFIX = 'data:image/svg+xml;base64,'

describe('media/great-icons/theme.json 契约', () => {
  const entries = Object.entries(theme.iconDefinitions)

  it('保留全部 303 枚定义：249 枚原始 UTF-8 SVG + 54 枚 base64 PNG，无 base64 SVG 膨胀', () => {
    expect(entries).toHaveLength(303)
    const svgEntries = entries.filter(([, def]) => def.startsWith('<svg'))
    const pngEntries = entries.filter(([, def]) => def.startsWith(PNG_DATA_URI_PREFIX))
    const base64SvgEntries = entries.filter(([, def]) => def.startsWith(SVG_BASE64_PREFIX))

    expect(base64SvgEntries).toEqual([])
    expect(svgEntries).toHaveLength(249)
    expect(pngEntries).toHaveLength(54)
    expect(svgEntries.length + pngEntries.length).toBe(entries.length)
  })

  it('全部 249 枚 SVG 合法、保留 viewBox、无脚本/事件处理器/外链/巨型位图残留', () => {
    const svgEntries = entries.filter(([, def]) => def.startsWith('<svg'))
    expect(svgEntries.length).toBe(249)

    for (const [id, svg] of svgEntries) {
      expect(svg.startsWith('<svg'), `${id} 必须以 <svg 开头`).toBe(true)
      expect(svg.endsWith('</svg>'), `${id} 必须以 </svg> 结尾`).toBe(true)
      expect(svg, `${id} 必须保留 viewBox 以正确缩放`).toMatch(/\bviewBox\s*=\s*"[^"]+"/i)
      expect(svg, `${id} 不得含 <script>`).not.toMatch(/<script\b/i)
      expect(svg, `${id} 不得含事件处理器 on*`).not.toMatch(/\son[a-z]+\s*=/i)
      expect(svg, `${id} 不得含 <foreignObject>`).not.toMatch(/<foreignObject\b/i)
      expect(svg, `${id} 不得含内嵌位图 <image>`).not.toMatch(/<image\b/i)
      expect(svg, `${id} 不得含 data:image/ 位图残片`).not.toMatch(/data:image\//i)
      expect(svg, `${id} 不得含外部 href/src`).not.toMatch(/(?:href|src)\s*=\s*['"]\s*(?:https?:|\/\/|javascript:)/i)
      expect(svg, `${id} 不得含外部 url()`).not.toMatch(/url\(\s*['"]?\s*https?:/i)
      expect(svg, `${id} 路径中不得残留命令前孤立逗号`).not.toMatch(/\bd="[^"]*,\s*[a-zA-Z]/)
    }

    // _f_singularity 已从 144 KiB 内嵌 PNG 假 SVG 矢量化为轻量真 SVG
    const singularity = theme.iconDefinitions._f_singularity
    expect(singularity.startsWith('<svg')).toBe(true)
    expect(singularity.length).toBeLessThan(16 * 1024)

    // 防止未来直接跑原始 SVGO 导致这 5 枚上游含 ", <cmd>" 路径的图标被静默截断
    expect(theme.iconDefinitions._f_json.length).toBeGreaterThan(600)
    expect(theme.iconDefinitions._f_json5.length).toBeGreaterThan(700)
    expect(theme.iconDefinitions._f_font.length).toBeGreaterThan(350)
    expect(theme.iconDefinitions._f_tslint.length).toBeGreaterThan(900)
    expect(theme.iconDefinitions._f_jupyter.length).toBeGreaterThan(350)
  })

  it('全部 303 枚定义均能解析为合法 data:image/ URL 且缓存生效', () => {
    for (const [id, raw] of entries) {
      const uri = resolveIconDataUri(id)
      expect(uri, `${id} 应能解析出 data URI`).toBeDefined()
      if (raw.startsWith('<svg')) {
        expect(uri!.startsWith(SVG_DATA_URI_PREFIX), `${id} SVG 应编码为 utf-8 data URI`).toBe(true)
        const payload = uri!.slice(SVG_DATA_URI_PREFIX.length)
        expect(payload, `${id} 编码载荷不得残留未转义 #`).not.toContain('#')
        expect(payload, `${id} 编码载荷不得残留未转义 < > " ' 换行`).not.toMatch(/[<>"'\r\n]/)
        expect(decodeURIComponent(payload), `${id} 应可无损解回原始 SVG`).toBe(raw)
      } else {
        expect(uri, `${id} PNG 应原样透传`).toBe(raw)
      }
      // 二次查询命中缓存，返回同一引用
      expect(resolveIconDataUri(id)).toBe(uri)
    }
  })
})

describe('workspaceFileIcons 运行时编码与映射', () => {
  it('转义 % # < > " \' 与换行等特殊字符，并可安全解回含颜色值的原始 SVG', () => {
    const sample = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16">\r\n' +
      '<rect width="100%" height="100%" fill="#1C305E" data-quote=\'ok\'/>\n' +
      '<text x="50%" y="50%">ξ</text></svg>'
    const uri = iconDefinitionToDataUri(sample)
    expect(uri.startsWith(SVG_DATA_URI_PREFIX)).toBe(true)
    const encoded = uri.slice(SVG_DATA_URI_PREFIX.length)
    expect(encoded).toContain('%25')
    expect(encoded).toContain('%23')
    expect(encoded).toContain('%3C')
    expect(encoded).toContain('%3E')
    expect(encoded).toContain('%22')
    expect(encoded).toContain('%27')
    expect(encoded).toContain('%0D')
    expect(encoded).toContain('%0A')
    expect(encoded).not.toMatch(/[#<>"'\r\n]/)
    expect(decodeURIComponent(encoded)).toBe(sample)
  })

  it('PNG base64 data URI 透传不变', () => {
    const png = 'data:image/png;base64,iVBORw0KGgo='
    expect(iconDefinitionToDataUri(png)).toBe(png)
  })

  it('文件名、复合后缀、Vsidian 覆盖与目录/根/缺失资源回退无回归', () => {
    expect(resolveFileIconId('diagram.excalidraw.md')).toBe('_f_excalidraw')
    expect(resolveFileIconId('board.canvas')).toBe('_f_graphviz')
    expect(resolveFileIconId('index.base')).toBe('_f_database')
    expect(resolveFileIconId('sample.schema.json')).toBe('_f_json')
    expect(resolveFileIconId('view.blade.php')).toBe('_f_blade')
    expect(resolveFileIconId('notes.md')).toBe('_f_markdown')
    expect(resolveFileIconId('Singularity')).toBe('_f_singularity')
    expect(resolveFileIconId('container.def')).toBe('_f_singularity')
    expect(resolveFileIconId('unknown.xyzzy')).toBe(theme.file)
    // 上游 2.1.125 缺失 _fd_conf/_fd_conf-open 资源，conf/config/configs 目录应安全回退到默认文件夹图标
    expect(resolveFileIconId('conf', 'folder', false)).toBe(theme.folder)
    expect(resolveFileIconId('configs', 'folder', true)).toBe(theme.folderExpanded)
    // 目录与工作区根
    expect(resolveFileIconId('src', 'folder', false)).toBe('_fd_src')
    expect(resolveFileIconId('src', 'folder', true)).toBe('_fd_src-open')
    expect(resolveFileIconId('custom-dir', 'folder', false)).toBe(theme.folder)
    expect(resolveFileIconId('custom-dir', 'folder', true)).toBe(theme.folderExpanded)
    expect(resolveFileIconId('vault', 'root', false)).toBe(theme.rootFolder)
    expect(resolveFileIconId('vault', 'root', true)).toBe(theme.rootFolderExpanded)
  })

  it('paintFileIcon 写入 data URI 并对同图标去重跳过重复赋值', () => {
    const img = fakeImage()
    paintFileIcon(img as unknown as HTMLImageElement, 'diagram.excalidraw.md', 'file')
    expect(img.dataset.icon).toBe('_f_excalidraw')
    expect(img.src.startsWith(SVG_DATA_URI_PREFIX)).toBe(true)

    // 验证 PNG 图标透传不变（54 枚 PNG 之一：LICENSE -> _f_key）
    paintFileIcon(img as unknown as HTMLImageElement, 'LICENSE', 'file')
    expect(img.dataset.icon).toBe('_f_key')
    expect(img.src.startsWith(PNG_DATA_URI_PREFIX)).toBe(true)
    expect(img.src).toBe(theme.iconDefinitions._f_key)

    // 同图标再次绘制不覆写 src
    img.src = 'sentinel'
    paintFileIcon(img as unknown as HTMLImageElement, 'LICENSE', 'file')
    expect(img.src).toBe('sentinel')
  })
})

describe('scripts/importGreatIcons.mjs 离线导入规范', () => {
  it('SVG 输出精简 UTF-8 文本、补全 viewBox 并清洗命令前逗号，PNG 保留 base64', async () => {
    const { formatIconDefinition, normalizeSvgIcon } = await loadImporter()
    const rawSvg = '<?xml version="1.0" encoding="UTF-8"?>\n<!-- comment -->\n' +
      '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64">\n' +
      '  <path fill="#FBC234" d="M0,0, L64,64z"/>\n' +
      '</svg>\n'
    const normalized = normalizeSvgIcon(rawSvg, '_f_sample')
    expect(normalized.startsWith('<svg')).toBe(true)
    expect(normalized.endsWith('</svg>')).toBe(true)
    expect(normalized).toContain('viewBox="0 0 64 64"')
    expect(normalized).not.toContain('<?xml')
    expect(normalized).not.toContain('<!--')
    expect(normalized).not.toMatch(/\bd="[^"]*,\s*[a-zA-Z]/)

    const svgDef = formatIconDefinition('./icons/sample.svg', Buffer.from(rawSvg, 'utf8'), '_f_sample')
    expect(svgDef.startsWith('<svg')).toBe(true)
    expect(svgDef.startsWith(SVG_BASE64_PREFIX)).toBe(false)

    const pngBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47])
    const pngDef = formatIconDefinition('./icons/sample.png', pngBytes, '_f_png')
    expect(pngDef).toBe(PNG_DATA_URI_PREFIX + pngBytes.toString('base64'))
  })

  it('拒绝含脚本、事件处理器、外链或内嵌位图的不安全 SVG', async () => {
    const { normalizeSvgIcon } = await loadImporter()
    expect(() => normalizeSvgIcon('<svg viewBox="0 0 16 16"><script>alert(1)</script></svg>', 'bad')).toThrow()
    expect(() => normalizeSvgIcon('<svg viewBox="0 0 16 16" onload="x()"><path d="M0 0"/></svg>', 'bad')).toThrow()
    expect(() => normalizeSvgIcon('<svg viewBox="0 0 16 16"><image href="data:image/png;base64,AA=="/></svg>', 'bad')).toThrow()
    expect(() => normalizeSvgIcon('<svg viewBox="0 0 16 16"><use href="https://evil.example/a.svg"/></svg>', 'bad')).toThrow()
  })
})
