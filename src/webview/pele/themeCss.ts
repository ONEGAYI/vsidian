// themeCSS 只在尚未挂载的 SVG 文档里匹配。绝不将整段样式插入 webview，
// 不允许导入、外部资源、脚本或影响页面布局的声明。
import { parse, specificity, stringify } from 'parsel-js'

const allowed = /^(?:fill|stroke|color|background-color|opacity|fill-opacity|stroke-opacity|stroke-width|stroke-dasharray|stroke-linecap|stroke-linejoin|font-size|font-weight|font-family|font-style|text-decoration|rx|ry)$/
const unsafe = /[\\;{}<>@]|\/\*|\b(?:url|var|attr|image-set|expression)\s*\(/i

// 列表要按实际命中元素的选择器分别比较。稳定排序使同优先级仍按声明顺序覆盖。
function orderedRules(sheet: CSSStyleSheet) {
  const rules = []
  for (const rule of sheet.cssRules) {
    if (!(rule instanceof CSSStyleRule)) continue
    const selector = rule.selectorText === '&' ? ':root' : rule.selectorText
    try {
      const tree = parse(selector)
      if (!tree) continue
      for (const branch of tree.type === 'list' ? tree.list : [tree]) {
        rules.push({ selector: stringify(branch), rank: specificity(branch), style: rule.style })
      }
    } catch {
      // 浏览器支持、解析器未识别的转义选择器仍交给原生匹配。
      rules.push({ selector, rank: [0, 0, 0], style: rule.style })
    }
  }
  return rules.sort(({ rank: a }, { rank: b }) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2])
}

export function applyDiagramCss(root: SVGSVGElement, css: string): void {
  const sheet = new CSSStyleSheet()
  sheet.replaceSync(css)
  const doc = root.ownerDocument
  // 临时补上旧选择器所用的身份。Pele 的箭头是独立路径，甘特任务使用 data-id。
  const tasks = root.querySelectorAll<SVGElement>('.pele-task > rect')
  for (const task of tasks) task.id = task.parentElement!.getAttribute('data-id') ?? ''
  const marker = doc.createElementNS(root.namespaceURI, 'marker')
  marker.id = 'arrowhead'
  const path = doc.createElementNS(root.namespaceURI, 'path')
  marker.appendChild(path)
  const line = doc.createElementNS(root.namespaceURI, 'line')
  line.setAttribute('marker-end', 'url(#arrowhead)')
  // 保留 classDef / style 写入的行内样式。themeCSS 中同一属性可由后面的
  // 规则继续覆盖，!important 优先。所有规则匹配完成后再修改目标元素。
  const matched = new Map<SVGElement, Map<string, { value: string; priority: string }>>()
  for (const { selector, style } of orderedRules(sheet)) {
    const targets = new Set<SVGElement>()
    try {
      for (const el of doc.querySelectorAll<SVGElement>(selector)) targets.add(el)
      if (path.matches(selector) || marker.matches(selector)) {
        for (const el of root.querySelectorAll<SVGElement>('.pele-marker')) targets.add(el)
      }
      if (line.matches(selector)) {
        for (const el of root.querySelectorAll<SVGElement>('.messageLine0,.messageLine1')) targets.add(el)
      }
    } catch { continue }
    for (const key of Array.from(style)) {
      const value = style.getPropertyValue(key)
      if (!allowed.test(key) || unsafe.test(value)) continue
      const priority = style.getPropertyPriority(key)
      for (const el of targets) {
        const declarations = matched.get(el) ?? new Map()
        // 旧版 HTML 标签用 color，SVG 文字用 fill。
        const property = key === 'color' && el.matches('text,tspan,.edgeLabel') ? 'fill' : key
        const inline = el.style.getPropertyValue(property)
        const defaultRadius = (property === 'rx' || property === 'ry') && inline === 'var(--_r)'
        if (!priority && (declarations.get(property)?.priority || (inline && !defaultRadius))) continue
        declarations.set(property, { value, priority })
        matched.set(el, declarations)
      }
    }
  }
  for (const task of tasks) task.removeAttribute('id')
  for (const [el, declarations] of matched) {
    for (const [property, { value, priority }] of declarations) el.style.setProperty(property, value, priority)
  }
}
