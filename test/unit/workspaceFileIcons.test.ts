import { describe, expect, it } from 'vitest'
import theme from '../../media/great-icons/theme.json'
import { iconDefinitionToDataUri, paintFileIcon, resolveFileIconId, resolveIconDataUri } from '../../src/webview/workspaceFileIcons'

type ImportGreatIconsModule = {
  normalizeSvgIcon: (rawSvg: string, id?: string) => string
  formatIconDefinition: (iconPath: string, buffer: Buffer, id?: string) => string
  buildSvgoInvocation: (
    configPath: string,
    inDir: string,
    outDir: string,
    platform?: NodeJS.Platform,
  ) => { command: string; args?: string[]; options: { encoding: string; shell: boolean } }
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

  it('全部 249 枚 SVG 合法、根标签保留 xmlns 与 viewBox、通过收紧后的安全校验且无巨型位图残留', async () => {
    const { normalizeSvgIcon } = await loadImporter()
    const svgEntries = entries.filter(([, def]) => def.startsWith('<svg'))
    expect(svgEntries.length).toBe(249)

    for (const [id, svg] of svgEntries) {
      expect(svg.startsWith('<svg'), `${id} 必须以 <svg 开头`).toBe(true)
      expect(svg.endsWith('</svg>'), `${id} 必须以 </svg> 结尾`).toBe(true)
      const openTag = svg.match(/^<svg\b[^>]*>/i)?.[0] ?? ''
      expect(openTag, `${id} 根 <svg> 必须声明 xmlns`).toMatch(/\bxmlns\s*=\s*"http:\/\/www\.w3\.org\/2000\/svg"/i)
      expect(openTag, `${id} 根 <svg> 必须保留 viewBox 以正确缩放`).toMatch(/\bviewBox\s*=\s*"[^"]+"/i)
      expect(svg, `${id} 路径中不得残留命令前孤立逗号`).not.toMatch(/\bd="[^"]*,\s*[a-zA-Z]/)
      // 每枚 SVG 都必须通过收紧后的离线导入校验器且保持规范化幂等
      expect(normalizeSvgIcon(svg, id), `${id} 应通过 normalizeSvgIcon 安全与结构校验`).toBe(svg)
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

  it('允许内部 # 片段 href/url()，拒绝实体混淆、非 # href/url()、data:text/html、@import 与根标签缺失 viewBox/xmlns', async () => {
    const { normalizeSvgIcon } = await loadImporter()
    const validInternal =
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16">' +
      '<defs><linearGradient id="g-1"><stop offset="0%" stop-color="#fff"/></linearGradient>' +
      '<path id="p.1" d="M0 0h16v16H0z"/></defs>' +
      '<use href="#p.1" xlink:href="#p.1" fill="url(#g-1)"/></svg>'
    expect(normalizeSvgIcon(validInternal, 'ok')).toBe(validInternal)

    const wrap = (body: string) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16">${body}</svg>`
    const rejectedCases: Array<[string, string]> = [
      ['脚本标签', wrap('<script>alert(1)</script>')],
      ['事件处理器', '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" onload="x()"><path d="M0 0"/></svg>'],
      ['内嵌位图 image', wrap('<image href="data:image/png;base64,AA=="/>')],
      ['外部 https href', wrap('<use href="https://evil.example/a.svg#x"/>')],
      ['协议相对 xlink:href', wrap('<use xlink:href="//evil.example/a.svg#x"/>')],
      ['相对文件 href', wrap('<use href="other.svg#x"/>')],
      ['空 href', wrap('<use href=""/>')],
      ['data:text/html href', wrap('<a href="data:text/html,&lt;script&gt;alert(1)&lt;/script&gt;"><path d="M0 0"/></a>')],
      ['数值实体混淆 javascript href', wrap('<a href="&#106;avascript:alert(1)"><path d="M0 0"/></a>')],
      ['十六进制实体混淆 https href', wrap('<use xlink:href="&#x68;ttps://evil.example/a.svg"/>')],
      ['命名实体 &colon; 混淆', wrap('<a href="javascript&colon;alert(1)"><path d="M0 0"/></a>')],
      ['协议相对 url(//...)', wrap('<path fill="url(//evil.example/a.svg#g)" d="M0 0"/>')],
      ['外部 url(https://...)', wrap('<path fill="url(https://evil.example/a.svg#g)" d="M0 0"/>')],
      ['data:text/html url()', wrap('<path fill="url(data:text/html,foo)" d="M0 0"/>')],
      ['CSS 转义混淆 url()', wrap('<style>path{fill:\\75rl(https://evil.example/a.svg#g)}</style><path d="M0 0"/>')],
      ['CSS @import', wrap('<style>@import url("https://evil.example/a.css");</style><path d="M0 0"/>')],
      ['CSS 转义混淆 @import', wrap('<style>@\\69mport "//evil.example/a.css";</style><path d="M0 0"/>')],
      ['CSS 注释拆断 @import', wrap('<style>@/*x*/import "//evil.example/a.css";</style><path d="M0 0"/>')],
      ['仅子元素含 viewBox 而根 <svg> 缺失', '<svg xmlns="http://www.w3.org/2000/svg"><symbol viewBox="0 0 16 16"><path d="M0 0"/></symbol></svg>'],
      ['根 <svg> 缺失 xmlns', '<svg viewBox="0 0 16 16"><path d="M0 0"/></svg>'],
    ]
    for (const [label, payload] of rejectedCases) {
      expect(() => normalizeSvgIcon(payload, label), `应拒绝：${label}`).toThrow()
    }
  })

  it('buildSvgoInvocation 在 Windows 构造带引号整条命令（防 DEP0190 与空格路径），非 Windows 走直传参数数组', async () => {
    const { buildSvgoInvocation } = await loadImporter()
    const cfg = 'C:\\Users\\My User\\Temp\\svgo.config.cjs'
    const inDir = 'C:\\Users\\My User\\Temp\\in dir'
    const outDir = 'C:\\Users\\My User\\Temp\\out dir'

    const win = buildSvgoInvocation(cfg, inDir, outDir, 'win32')
    expect(win.args).toBeUndefined()
    expect(win.options.shell).toBe(true)
    expect(win.command).toContain(`--config "${cfg}"`)
    expect(win.command).toContain(`-f "${inDir}"`)
    expect(win.command).toContain(`-o "${outDir}"`)

    const posix = buildSvgoInvocation('/tmp/my cfg.cjs', '/tmp/in dir', '/tmp/out dir', 'linux')
    expect(posix.command).toBe('npx')
    expect(posix.options.shell).toBe(false)
    expect(posix.args).toEqual(['--yes', 'svgo@3.3.2', '--config', '/tmp/my cfg.cjs', '-f', '/tmp/in dir', '-o', '/tmp/out dir', '--quiet'])
  })
})
