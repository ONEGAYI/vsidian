import { effectiveCalloutTypes, type EffectiveCalloutType } from '../shared/addonCallouts'
import type { AddonSuggestionContext, AddonSuggestionItem } from '../shared/addonSuggestions'
import { t } from '../shared/i18n'
import type { AddonSuggestionRegistry } from './addonSuggestions'
import type { AddonViewsRuntime } from './addonViews'
import type { CalloutRegistry } from './calloutRegistry'
import { mountCalloutAppearanceProbe } from './calloutMenuPreview'
import { liveHtmlDocScopeOf } from './liveHtml'

function candidates(types: readonly EffectiveCalloutType[], context: AddonSuggestionContext): AddonSuggestionItem[] {
  const { from, to, line, query } = context
  const current = context.cause === 'invoke' ? line.text.slice(from - line.from, to - line.from).toLowerCase() : ''
  const close = line.text[to - line.from] === ']' ? '' : ']'
  const rows: { rank: number; item: AddonSuggestionItem }[] = []
  for (const type of types) {
    const { id, aliases } = type
    const subtitle = type.addonId ? type.nameZh : t('callout.zh.' + id)
    const words = [id, ...aliases, subtitle?.toLowerCase() ?? '']
    const rank = !query || words.includes(query) ? 0 : words.some(word => word.startsWith(query)) ? 1 :
      words.some(word => word.includes(query)) ? 2 : -1
    if (rank < 0) continue
    const start = id.indexOf(query)
    rows.push({ rank, item: {
      id, label: id, subtitle, insertText: id + close,
      badge: current === id || aliases.includes(current) ? t('suggestions.calloutCurrent') : undefined,
      highlights: query && start >= 0 ? [{ from: start, to: start + query.length }] : undefined,
    } })
  }
  return rows.sort((a, b) => a.rank - b.rank).map(row => row.item)
}

/** 只消费平台已判定的类型槽。输入中的中文、空槽和缺失的 ] 不进入正式解析器。 */
export function calloutSuggestions(
  registry: AddonSuggestionRegistry,
  callouts: CalloutRegistry,
  views: Pick<AddonViewsRuntime, 'applyEdits'>,
): () => void {
  let seq = 0
  const result = registry.register({
    addonId: '@builtin', generation: 0,
    command: () => false,
    reportFault: detail => console.warn('[vsidian] callout suggestion:', detail),
    apply(instanceId, request) {
      // 确认是一次原子写入。已有右括号不在替换范围内，选区随同一笔事务越过它。
      const edit = request.changes[0]
      const head = edit.offset + edit.text.length + (edit.text.endsWith(']') ? 0 : 1)
      return views.applyEdits({ addonId: 'onegayi.vsidian', instanceId, opId: 'callout-' + ++seq,
        request: { ...request, selection: { anchor: head, head } } })
    },
    decorateList(view, rows, items) {
      const icons = rows.map((row, i) => {
        row.classList.add('vsidian-callout-choice')
        if (items[i].badge) row.setAttribute('aria-current', 'true')
        const tile = document.createElement('span')
        tile.className = 'vsidian-callout-choice-tile'
        tile.setAttribute('aria-hidden', 'true')
        const icon = document.createElement('span')
        tile.append(icon)
        row.prepend(tile)
        return icon
      })
      const ids = new Set(items.map(item => item.id))
      const probe = mountCalloutAppearanceProbe({
        scopeRoot: document.getElementById('app') ?? document.body,
        docScope: liveHtmlDocScopeOf(view.state) ?? undefined,
        types: effectiveCalloutTypes(callouts.snapshot).filter(type => ids.has(type.id)),
      }, ({ byId }) => {
        icons.forEach((icon, i) => {
          const paint = byId.get(items[i].id)
          if (!paint) return
          icon.parentElement!.style.color = paint.iconColor
          // 仅使用正文已完成净化的 SVG；绝不把组件提交的 icon 文本当作 HTML。
          icon.innerHTML = paint.iconSvg ?? ''
          icon.style.webkitMaskImage = icon.style.maskImage = paint.iconSvg ? 'none' : paint.iconMask
          icon.style.backgroundColor = paint.iconSvg ? 'transparent' : 'currentColor'
        })
      })
      // 新片段的 link 入树和样式表实际生效不是同一时刻。
      const loaded = (event: Event) => {
        if (event.target instanceof HTMLLinkElement && event.target.rel === 'stylesheet') probe.refresh()
      }
      document.head.addEventListener('load', loaded, true)
      return () => {
        document.head.removeEventListener('load', loaded, true)
        probe.dispose()
      }
    },
  }, {
    id: 'callout', purpose: 'callout', name: t('contextMenu.calloutType'),
    on: ['enter', 'input', 'delete', 'commit', 'invoke'],
    trigger({ cause, line, head, field }) {
      if (field?.kind !== 'callout-type') return null
      const { from, to } = field
      if (cause === 'enter' && from !== to) return null
      return { from, to, query: cause === 'invoke' ? '' : line.text.slice(from - line.from, head - line.from).toLowerCase() }
    },
    query(context, { signal, publish }) {
      const rows = () => candidates(effectiveCalloutTypes(callouts.snapshot), context)
      callouts.onChanged(signal, () => publish(rows()))
      return rows()
    },
  })
  if (!result.ok) throw new Error('callout suggestion: ' + result.reason)
  return result.dispose
}
