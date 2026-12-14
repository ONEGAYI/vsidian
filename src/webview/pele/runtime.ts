// 用公开的 Diagram.parse 取得 Pele 已解析、合并的 frontmatter 和 init，避免再引入
// 一个 YAML 解释器。按模型记录配置，不在异步加载图型或公式时共享可变站点配置。
import { detectType, parse, PeleError, register, registered, render, type Diagram, type DiagramType, type RenderOptions } from 'pele/core'
import { prepareMedia } from './media'
import { applyTheme, themeOptions } from './theme'

export type Config = NonNullable<RenderOptions['config']>
export type SiteConfig = Record<string, unknown>
const configurations = new WeakMap<object, Config>()
const loaders = {
  agentflow: () => import('pele/diagrams/agentflow'),
  architecture: () => import('pele/diagrams/architecture'),
  block: () => import('pele/diagrams/block'),
  c4: () => import('pele/diagrams/c4'),
  class: () => import('pele/diagrams/class'),
  cynefin: () => import('pele/diagrams/cynefin'),
  er: () => import('pele/diagrams/er'),
  eventmodeling: () => import('pele/diagrams/eventmodeling'),
  flowchart: () => import('pele/diagrams/flowchart'),
  gantt: () => import('pele/diagrams/gantt'),
  gitGraph: () => import('pele/diagrams/gitGraph'),
  info: () => import('pele/diagrams/info'),
  ishikawa: () => import('pele/diagrams/ishikawa'),
  journey: () => import('pele/diagrams/journey'),
  kanban: () => import('pele/diagrams/kanban'),
  mindmap: () => import('pele/diagrams/mindmap'),
  packet: () => import('pele/diagrams/packet'),
  pie: () => import('pele/diagrams/pie'),
  quadrantChart: () => import('pele/diagrams/quadrantChart'),
  radar: () => import('pele/diagrams/radar'),
  railroad: () => import('pele/diagrams/railroad'),
  requirement: () => import('pele/diagrams/requirement'),
  sankey: () => import('pele/diagrams/sankey'),
  sequence: () => import('pele/diagrams/sequence'),
  state: () => import('pele/diagrams/state'),
  swimlane: () => import('pele/diagrams/swimlane'),
  timeline: () => import('pele/diagrams/timeline'),
  treeView: () => import('pele/diagrams/treeView'),
  treemap: () => import('pele/diagrams/treemap'),
  usecase: () => import('pele/diagrams/usecase'),
  venn: () => import('pele/diagrams/venn'),
  wardley: () => import('pele/diagrams/wardley'),
  xychart: () => import('pele/diagrams/xychart'),
} satisfies Record<DiagramType, () => Promise<{ default: Diagram<object> }>>

async function loadDiagram(type: DiagramType): Promise<void> {
  if (registered(type)) return
  const { default: diagram } = await loaders[type]()
  register({
    ...diagram,
    parse(source, config, title, line, limits) {
      const model = diagram.parse(source, config, title, line, limits)
      configurations.set(model, config)
      return model
    },
  })
}

export async function renderDiagram(
  id: string, source: string, site: SiteConfig | ((type: DiagramType) => SiteConfig),
  decorate?: (root: SVGSVGElement, theme: ReturnType<typeof themeOptions>) => void,
): Promise<{ svg: string }> {
  // 与 Pele 的源文本、SVG 默认预算一致，在类型识别前和媒体嵌入后也检查。
  if (source.length > 50_000) throw new PeleError('diagram-source-limit', 'limit')
  const type = detectType(source)
  if (type) await loadDiagram(type)
  // parse 负责携带源码位置的错误。链接和资源策略由宿主固定，图内配置不可覆盖。
  const model = parse(source, { maxEdges: 500 })
  const config = configurations.get(model) ?? {}
  const theme = themeOptions(model.type, typeof site === 'function' ? site(model.type) : site, config)
  const media = await prepareMedia(model, source)
  const draw = (options?: RenderOptions) => {
    const rendered = render(model, {
      idPrefix: id, autoDirection: false, links: false,
      fontSize: theme.fontSize, fontFamily: theme.fontFamily, padding: theme.padding,
      ...options,
    })
    const doc = new DOMParser().parseFromString(rendered.svg, 'image/svg+xml')
    if (doc.documentElement.localName !== 'svg') throw new Error('diagram-invalid-svg')
    const root = doc.documentElement as unknown as SVGSVGElement
    root.id = id
    applyTheme(root, theme)
    return root
  }
  // 只有图内字体规则需要预排版。预排版不解析媒体，公式只按最终字号测量一次。
  const applyCss = theme.css
    ? (await import('./themeCss')).prepareDiagramCss(theme.css, model, draw)
    : undefined
  const root = draw(media.options)
  applyCss?.(root)
  decorate?.(root, theme)
  await media.finish(root, theme.ink)
  const svg = new XMLSerializer().serializeToString(root)
  if (svg.length > 4_000_000) throw new PeleError('diagram-output-limit', 'limit')
  return { svg }
}
