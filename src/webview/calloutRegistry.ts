import {
  EMPTY_CALLOUT_REGISTRY, effectiveCalloutTypes, type CalloutRegistrySnapshot,
} from '../shared/addonCallouts'
import { parseCalloutIconValue } from '../shared/calloutIcon'
import { sanitizeCalloutIconSvg, scheduleCalloutIconRefresh } from './calloutIconMount'

/** SVG 经同一净化器后作为单引号 CSS 字符串；不让组件的引号、换行、转义符
 *  跨出变量值。装载器仍按最终计算值解析，主题/用户片段可替换默认值。 */
function defaultIcon(raw: string): string {
  const parsed = parseCalloutIconValue(raw)
  if (parsed.kind === 'id') return parsed.id
  const svg = parsed.kind === 'svg' ? sanitizeCalloutIconSvg(parsed.markup) : null
  if (!svg) return 'lucide-pencil'
  return "'" + svg.replace(/[\\'\n\r\f]/g, ch => '&#' + ch.charCodeAt(0) + ';') + "'"
}

/** 与内置 :where 表同为零特异性；只输出通过注册表守卫的标识与颜色。
 *  Live 与阅读共用 data-callout，换表不需要重建实例、重解析正文或派发编辑。 */
export function calloutDefaultCss(snapshot: CalloutRegistrySnapshot): string {
  return effectiveCalloutTypes(snapshot).filter(type => type.addonId).map(type => {
    const selector = [type.id, ...type.aliases].map(id => `[data-callout='${id}']`).join(', ')
    const color = type.color.includes(',') ? `rgb(${type.color})` : type.color
    return `:where(${selector}){--callout-color:${color};--callout-icon:${defaultIcon(type.icon)};}`
  }).join('\n')
}

/** 编辑页和独立导出页共用默认样式层。放在片段和主题之前，由各自的页面生命周期释放。 */
export function mountCalloutDefaults(snapshot: CalloutRegistrySnapshot): HTMLStyleElement | undefined {
  const css = calloutDefaultCss(snapshot)
  if (!css) return
  const style = document.createElement('style')
  style.textContent = css
  document.head.prepend(style)
  return style
}

export class CalloutRegistry {
  private current = EMPTY_CALLOUT_REGISTRY
  private style?: HTMLStyleElement
  private readonly updates = new EventTarget()

  onChanged(signal: AbortSignal, update: () => void): void {
    this.updates.addEventListener('change', update, { signal })
  }

  get snapshot(): CalloutRegistrySnapshot { return this.current }

  apply(snapshot: CalloutRegistrySnapshot): void {
    if (snapshot.version <= this.current.version) return
    this.style?.remove()
    this.style = mountCalloutDefaults(snapshot)
    this.current = snapshot
    this.updates.dispatchEvent(new Event('change'))
    scheduleCalloutIconRefresh()
  }

  dispose(): void {
    this.style?.remove()
    this.style = undefined
    this.current = EMPTY_CALLOUT_REGISTRY
  }
}
