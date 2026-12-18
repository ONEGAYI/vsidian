// 链接前置图标分类契约（纯逻辑）：覆盖普通内联链接、宽松链接目标、双链、
// 自动链接、页内锚点/纯图片链接/危险协议排除，以及本地目录/文件/待 stat
// 分类与网络 origin 归一（拒凭据/私网字面地址）。
import { describe, expect, it } from 'vitest'
import {
  classifyLinkIcon,
  pendingMarkdownIconName,
  type LinkIconSpec,
} from '../../src/shared/linkIcon'
import { webLinkOriginOf } from '../../src/shared/webLink'

function localOf(spec: LinkIconSpec): Extract<LinkIconSpec, { kind: 'local' }> {
  expect(spec.kind).toBe('local')
  return spec as Extract<LinkIconSpec, { kind: 'local' }>
}

describe('classifyLinkIcon 链接形态覆盖', () => {
  it('普通 Markdown 内联链接 / 宽松链接 / 自动链接按目标归为本地或网络', () => {
    expect(classifyLinkIcon('notes/guide.md')).toMatchObject({
      kind: 'local', mode: 'file', name: 'guide.md', path: 'notes/guide.md',
    })
    expect(classifyLinkIcon('含 空格/笔记.md')).toMatchObject({
      kind: 'local', mode: 'file', name: '笔记.md',
    })
    expect(classifyLinkIcon('https://github.com/foo/bar?q=1#readme')).toEqual({
      kind: 'web', origin: 'https://github.com', href: 'https://github.com/foo/bar?q=1#readme',
    })
    expect(classifyLinkIcon('HTTP://Example.COM:80/a')).toMatchObject({
      kind: 'web', origin: 'http://example.com',
    })
  })

  it('双链目标按 path 分类：别名与标题/块锚点不影响；本文件锚点不加图标', () => {
    expect(classifyLinkIcon('第二关', { wikilink: true })).toMatchObject({
      kind: 'local', mode: 'pending', name: '第二关', wikilink: true,
    })
    expect(classifyLinkIcon('目录/笔记.md|别名', { wikilink: true })).toMatchObject({
      kind: 'local', mode: 'file', name: '笔记.md', wikilink: true,
    })
    expect(classifyLinkIcon('笔记#标题', { wikilink: true })).toMatchObject({
      kind: 'local', mode: 'pending', name: '笔记', wikilink: true,
    })
    expect(classifyLinkIcon('笔记#^block-1', { wikilink: true }).kind).toBe('local')
    expect(classifyLinkIcon('#标题', { wikilink: true })).toEqual({ kind: 'none' })
    expect(classifyLinkIcon('#^块ID', { wikilink: true })).toEqual({ kind: 'none' })
  })

  it('页内锚点与纯图片链接不加图标', () => {
    expect(classifyLinkIcon('#标题')).toEqual({ kind: 'none' })
    expect(classifyLinkIcon('#^块ID')).toEqual({ kind: 'none' })
    expect(classifyLinkIcon('#')).toEqual({ kind: 'none' })
    expect(classifyLinkIcon('https://example.com/x', { imageOnly: true })).toEqual({ kind: 'none' })
    expect(classifyLinkIcon('file.md', { imageOnly: true })).toEqual({ kind: 'none' })
  })

  it.each([
    'javascript:alert(1)',
    'vbscript:msgbox(1)',
    'data:text/html,<script></script>',
    'mailto:someone@example.com',
    'file:///d:/notes/a.md',
    'ftp://example.com/a',
    'tel:+1234',
    '//example.com/protocol-relative',
    '',
    '   ',
  ])('危险或不支持目标 %s 不加图标', (target) => {
    expect(classifyLinkIcon(target)).toEqual({ kind: 'none' })
  })

  it('网络链接：凭据 URL 与私网/回环/保留地址仅兜底不发请求（origin 为 null）；畸形 URL 不加图标', () => {
    expect(classifyLinkIcon('https://user:pass@example.com/a')).toEqual({
      kind: 'web', origin: null, href: 'https://user:pass@example.com/a',
    })
    expect(classifyLinkIcon('http://127.0.0.1/a')).toEqual({
      kind: 'web', origin: null, href: 'http://127.0.0.1/a',
    })
    expect(classifyLinkIcon('http://192.168.1.2/a')).toEqual({
      kind: 'web', origin: null, href: 'http://192.168.1.2/a',
    })
    expect(classifyLinkIcon('http://[::1]/')).toEqual({
      kind: 'web', origin: null, href: 'http://[::1]/',
    })
    expect(classifyLinkIcon('http://[fe80::1]/')).toEqual({
      kind: 'web', origin: null, href: 'http://[fe80::1]/',
    })
    expect(classifyLinkIcon('http://'))
      .toEqual({ kind: 'none' })
  })
})

describe('本地目录 / 文件 / 待 stat 分类', () => {
  it('尾斜杠路径与 . / .. 直接判为目录（保留目录名供文件夹图标匹配）', () => {
    expect(classifyLinkIcon('docs/')).toMatchObject({ kind: 'local', mode: 'dir', name: 'docs' })
    expect(classifyLinkIcon('./第二关/')).toMatchObject({ kind: 'local', mode: 'dir', name: '第二关' })
    expect(classifyLinkIcon('.')).toMatchObject({ kind: 'local', mode: 'dir', name: '.' })
    expect(classifyLinkIcon('..')).toMatchObject({ kind: 'local', mode: 'dir', name: '..' })
    expect(classifyLinkIcon('./sub/../')).toMatchObject({ kind: 'local', mode: 'dir', name: '..' })
  })

  it('显式扩展名按文件分类（含最长复合后缀与 URL 编码路径/行号剥离）', () => {
    expect(classifyLinkIcon('drawing.excalidraw.md')).toMatchObject({
      kind: 'local', mode: 'file', name: 'drawing.excalidraw.md',
    })
    expect(classifyLinkIcon('docs/%E7%AC%AC%E4%BA%8C%E5%85%B3.md:103')).toMatchObject({
      kind: 'local', mode: 'file', name: '第二关.md',
    })
    expect(classifyLinkIcon('./a.pdf?raw=1#page=2')).toMatchObject({
      kind: 'local', mode: 'file', name: 'a.pdf',
    })
    expect(classifyLinkIcon('C:/notes/方案.ts')).toMatchObject({
      kind: 'local', mode: 'file', name: '方案.ts',
    })
    expect(classifyLinkIcon('.gitignore')).toMatchObject({
      kind: 'local', mode: 'pending', name: '.gitignore',
    })
  })

  it('无后缀本地链接待宿主 stat 区分目录/文件，默认按 .md 兜底', () => {
    const link = localOf(classifyLinkIcon('./第二关'))
    expect(link).toMatchObject({ kind: 'local', mode: 'pending', name: '第二关' })
    expect(link.wikilink).toBeUndefined()
    expect(pendingMarkdownIconName(link.name)).toBe('第二关.md')
    expect(pendingMarkdownIconName('已经.md')).toBe('已经.md')
    expect(classifyLinkIcon('第二关', { wikilink: true })).toMatchObject({
      kind: 'local', mode: 'pending', name: '第二关', wikilink: true,
    })
  })
})

describe('webLinkOriginOf origin 归一与准入', () => {
  it('协议/主机小写、默认端口剥除、忽略 path/query/fragment', () => {
    expect(webLinkOriginOf('HTTPS://EXAMPLE.com:443/note/path?q=1#h')).toBe('https://example.com')
    expect(webLinkOriginOf('http://example.com:8080/x')).toBe('http://example.com:8080')
    expect(webLinkOriginOf('https://example.com/x?secret=1')).toBe('https://example.com')
  })

  it('凭据/非 http(s)/私网字面地址返回 null', () => {
    expect(webLinkOriginOf('https://user:pw@example.com/')).toBeNull()
    expect(webLinkOriginOf('ftp://example.com/')).toBeNull()
    expect(webLinkOriginOf('http://10.0.0.1/')).toBeNull()
    expect(webLinkOriginOf('http://127.0.0.1/')).toBeNull()
    expect(webLinkOriginOf('http://[::ffff:192.168.1.1]/')).toBeNull()
  })
})
