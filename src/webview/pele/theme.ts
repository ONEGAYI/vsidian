import type { DiagramType } from 'pele/core'
import type { Config, SiteConfig } from './runtime'

// Mermaid 内置主题的主色、描边、文字、连线、画布、分组色。
const palettes = {
  default: ['#ececff', '#9370db', '#333333', '#333333', '#ffffff', '#ffffde'],
  base: ['#fff4dd', '#aaaa33', '#333333', '#333333', '#ffffff', '#ffffde'],
  forest: ['#cde498', '#13540c', '#030303', '#006100', '#ffffff', '#cdffb2'],
  neutral: ['#eeeeee', '#999999', '#333333', '#666666', '#ffffff', '#f4f4f4'],
  dark: ['#1f2020', '#cccccc', '#cccccc', '#cccccc', '#333333', '#242626'],
} as const

function record(value: unknown): Config {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Config : {}
}

export function color(value: unknown): string | undefined {
  if (typeof value !== 'string') return
  const v = value.trim()
  if (!/^(?:#[\da-f]{3,8}|[a-z]+|(?:rgba?|hsla?)\([\d.% ,+/-]+\))$/i.test(v)) return
  if (typeof CSS === 'undefined' || CSS.supports('color', v)) return v
}

// Pele 布局与 SVG 文字共用像素字号。交给浏览器按当前文档的根字号、继承字号
// 和 CSS 单位换算。固定像素走快速路径，避免每张普通图都触发布局。
function fontPixels(value: unknown): number {
  const input = String(value ?? 16).trim()
  let size: number
  if (/^(?:\d*\.)?\d+(?:px)?$/i.test(input)) {
    size = parseFloat(input)
  } else if (/^(?:\d*\.)?\d+(?:rem|em|%|pt|pc|in|mm|cm|ex|ch)$/i.test(input)) {
    const span = document.createElement('span')
    span.style.cssText = `position:fixed;visibility:hidden;font-size:${input}`
    document.body.append(span)
    try {
      size = parseFloat(getComputedStyle(span).fontSize)
    } finally {
      span.remove()
    }
  } else return 16
  return Number.isFinite(size) ? Math.max(6, Math.min(size, 128)) : 16
}

export function themeOptions(type: DiagramType, site: SiteConfig, config: Config) {
  const named = typeof config.theme === 'string' && Object.hasOwn(palettes, config.theme)
  const local = record(config.themeVariables)
  const explicitMode = typeof local.darkMode === 'boolean' && (!named || config.theme === 'base')
  const name = explicitMode ? (local.darkMode ? 'dark' : 'base') : named ? config.theme : site.theme
  const [fill, border, ink, line, bg, alt] =
    typeof name === 'string' && Object.hasOwn(palettes, name) ? palettes[name as keyof typeof palettes] : palettes.default
  // 图内选了独立主题时清掉上层预设的颜色；只指定个别变量时逐键覆盖。
  const inherited = named ? {} : record(site.themeVariables)
  const vars = { ...inherited, ...local }
  const pick = (...keys: string[]) => {
    for (const values of [local, vars]) {
      for (const key of keys) {
        const value = color(values[key])
        if (value) return value
      }
    }
  }
  const font = config.fontFamily ?? vars.fontFamily ?? site.fontFamily
  const foreground = pick('primaryTextColor', 'textColor') ?? ink
  const background = pick('background') ?? bg
  const colors = {
    bg: background, fg: foreground, muted: pick('textColor') ?? foreground,
    surface: pick('mainBkg', 'primaryColor') ?? fill,
    'surface-alt': pick('clusterBkg', 'secondaryColor', 'tertiaryColor') ?? alt,
    line: pick('lineColor', 'arrowheadColor') ?? line,
    border: pick('nodeBorder', 'primaryBorderColor') ?? border,
    accent: pick('secondaryBorderColor', 'primaryBorderColor') ?? border,
  }
  if (type === 'flowchart') {
    const flow = record(config.flowchart)
    const base = record(site.flowchart)
    const layout = config.layout ?? flow.defaultRenderer
    const curve = flow.curve ?? (layout === 'elk' ? 'step' : layout === 'dagre' ? 'basis' : base.curve)
    config.flowchart = { ...base, ...flow, curve: curve === 'rounded' ? 'step' : curve ?? 'basis' }
  }
  const padding = record(config[type]).diagramPadding
  // Pele 自己消费饼图等图型的系列色。
  config.themeVariables = vars
  return {
    type, colors, ink: foreground, pick, vars,
    padding: typeof padding === 'number' ? Math.min(512, Math.max(0, padding)) : undefined,
    background: pick('background'),
    css: typeof config.themeCSS === 'string' ? config.themeCSS : '',
    fontFamily: typeof font === 'string' && /^[\p{L}\p{N} _,"'-]{1,200}$/u.test(font)
      ? font : 'system-ui, "Segoe UI", "Microsoft YaHei", sans-serif',
    fontSize: fontPixels(config.fontSize ?? vars.fontSize),
  }
}

export function applyTheme(root: SVGSVGElement, theme: ReturnType<typeof themeOptions>): void {
  const { type, colors, pick, vars } = theme
  const all = (selector: string) => root.querySelectorAll<SVGElement>(selector)
  const alias = (selector: string, name: string) => {
    for (const el of all(selector)) el.classList.add(name)
  }
  const attr = (selector: string, key: string, value?: string) => {
    if (value) for (const el of all(selector)) el.setAttribute(key, value)
  }
  // 只拼已验证的颜色，避免将图内的任意字符串插入 style。独立 SVG 自带色板。
  const style = Object.entries(colors).map(([key, value]) => `--pele-${key}:${value}`).join(';')
  root.setAttribute('style', (root.getAttribute('style') ?? '') + ';' + style +
    (theme.background ? ';background-color:' + theme.background : ''))
  alias('.pele-node', 'node')
  alias('.pele-label', 'label')
  alias('.pele-node > :is(rect, polygon, ellipse, circle)', 'label-container')
  alias('.pele-cluster', 'cluster')
  alias('.pele-edge-label', 'edgeLabel')
  alias('.pele-edge-label rect', 'background')
  attr('.pele-edge-label rect', 'fill', pick('edgeLabelBackground'))
  attr('.pele-title', 'fill', pick('titleColor'))
  attr('.pele-cluster rect', 'stroke', pick('clusterBorder'))
  attr('.pele-cluster rect', 'fill-opacity', pick('clusterBkg') && '1')
  if (type === 'flowchart') {
    alias('.node .label', 'nodeLabel')
    alias('.pele-edge > path:not(.pele-marker)', 'flowchart-link')
    alias('.flowchart-link[stroke-width="2.5"]', 'edge-thickness-thick')
    alias('.flowchart-link[stroke-dasharray]', 'edge-pattern-dotted')
    attr('.edge-thickness-thick', 'stroke-width', '3.5')
  } else if (type === 'sequence') {
    alias('.edgeLabel text', 'messageText')
    alias('.pele-actor', 'actor')
    alias('.pele-note', 'note')
    alias('.pele-message > path:not(.pele-marker,[stroke-dasharray])', 'messageLine0')
    alias('.pele-message > path[stroke-dasharray]', 'messageLine1')
    attr('.actor rect', 'fill', pick('actorBkg'))
    attr('.actor rect', 'stroke', pick('actorBorder'))
    attr('.actor text', 'fill', pick('actorTextColor'))
    attr('.pele-lifeline', 'stroke', pick('actorLineColor'))
    attr('.pele-activation', 'stroke', pick('activationBorderColor'))
    attr('.pele-activation', 'fill', pick('activationBkgColor'))
    attr('.pele-note rect', 'fill', pick('noteBkgColor'))
    attr('.pele-note rect', 'stroke', pick('noteBorderColor'))
    attr('.pele-note text', 'fill', pick('noteTextColor'))
    attr('.pele-edges', 'stroke', pick('signalColor'))
    attr('.pele-marker[fill]', 'fill', pick('signalColor'))
    attr('.edgeLabel text', 'fill', pick('signalTextColor'))
    attr('.pele-sequence-number text', 'fill', pick('sequenceNumberColor'))
  } else if (type === 'er') {
    attr('.pele-er-stripes rect:nth-child(odd)', 'fill', pick('attributeBackgroundColorOdd', 'rowOdd'))
    attr('.pele-er-stripes rect:nth-child(even)', 'fill', pick('attributeBackgroundColorEven', 'rowEven'))
  } else if (type === 'gantt') {
    alias('.pele-task rect', 'task')
    attr('.pele-section', 'fill', pick('sectionBkgColor'))
    attr('.pele-section:nth-child(even)', 'fill', pick('sectionBkgColor2', 'altSectionBkgColor'))
    attr('.pele-grid path', 'stroke', pick('gridColor'))
    attr('.pele-task text', 'fill', pick('taskTextColor'))
    for (const [selector, prefix] of [['.pele-task','task'],['.pele-done','doneTask'],['.pele-active','activeTask'],['.pele-crit','crit']]) {
      attr(selector + ' rect', 'fill', pick(prefix + 'BkgColor'))
      attr(selector + ' rect', 'stroke', pick(prefix + 'BorderColor'))
      attr(selector + ' rect', 'fill-opacity', pick(prefix + 'BkgColor') && '1')
    }
  } else if (type === 'pie') {
    attr('.pele-slices', 'stroke', pick('pieStrokeColor'))
    attr('.pele-slice-labels text', 'fill', pick('pieSectionTextColor'))
    attr('.pele-legend', 'fill', pick('pieLegendTextColor'))
    attr('.pele-title', 'fill', pick('pieTitleTextColor'))
    if (/^[\d.]+(?:px)?$/.test(String(vars.pieStrokeWidth))) attr('.pele-slices', 'stroke-width', String(vars.pieStrokeWidth))
    if (Number.isFinite(Number(vars.pieOpacity))) attr('.pele-slice,.pele-legend-item rect', 'fill-opacity', String(Number(vars.pieOpacity)))
  }
}
