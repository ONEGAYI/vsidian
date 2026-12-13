import type { MessageKey } from '../shared/locales/en'
import { bindLocale } from './localeDom'
import { minimapProgressAtY, planMinimapScrollbar } from '../shared/minimapPlan'

let nextId = 0

/** 位置跟随原生滚动口，轨道作为兄弟节点悬在内容边距内；不接管列表的滚轮和滚动定位。 */
export function attachOverlayScrollbar(surface: HTMLElement, label: MessageKey): () => void {
  if (typeof ResizeObserver === 'undefined') return () => {}
  const region = surface.parentElement!
  const rail = document.createElement('div')
  const thumb = document.createElement('span')
  rail.className = 'vsidian-overlay-scrollbar vsidian-region-affordance'
  rail.hidden = true
  rail.tabIndex = 0
  rail.setAttribute('role', 'scrollbar')
  rail.setAttribute('aria-orientation', 'vertical')
  rail.setAttribute('aria-valuemin', '0')
  rail.setAttribute('aria-valuemax', '100')
  surface.id ||= 'vsidian-scrollport-' + ++nextId
  rail.setAttribute('aria-controls', surface.id)
  bindLocale(rail, 'aria-label', label)
  rail.append(thumb)
  region.append(rail)
  surface.classList.add('vsidian-overlay-scrollport')
  let frame = 0
  let drag: { id: number; offset: number } | undefined

  function measure() {
    const height = surface.clientHeight
    const total = surface.scrollHeight
    const max = total - height
    const progress = max > 0 ? Math.max(0, Math.min(1, surface.scrollTop / max)) : 0
    return { height, max, progress, plan: planMinimapScrollbar(height, height, total, progress) }
  }
  function sync() {
    frame = 0
    const { height, max, progress, plan } = measure()
    rail.hidden = max <= 0 || plan.travel <= 0
    if (rail.hidden) return
    rail.style.top = surface.offsetTop + 'px'
    rail.style.height = height + 'px'
    thumb.style.height = plan.height + 'px'
    thumb.style.transform = 'translateY(' + plan.top + 'px)'
    rail.setAttribute('aria-valuenow', String(Math.round(progress * 100)))
  }
  const schedule = () => { frame ||= requestAnimationFrame(sync) }
  const resize = new ResizeObserver(schedule)
  resize.observe(surface)
  const content = new MutationObserver(schedule)
  content.observe(surface, { childList: true, subtree: true, characterData: true, attributes: true,
    attributeFilter: ['class', 'hidden', 'open', 'style'] })
  surface.addEventListener('scroll', schedule, { passive: true })
  surface.addEventListener('load', schedule, true)
  const move = (event: PointerEvent) => {
    if (drag?.id !== event.pointerId) return
    const { max, plan } = measure()
    surface.scrollTop = minimapProgressAtY(event.clientY - rail.getBoundingClientRect().top, drag.offset, plan.travel) * max
  }
  rail.addEventListener('pointerdown', event => {
    if (!event.isPrimary || event.button !== 0 || drag) return
    event.preventDefault()
    const rect = thumb.getBoundingClientRect()
    drag = { id: event.pointerId, offset: event.target === thumb ? event.clientY - rect.top : rect.height / 2 }
    rail.setPointerCapture(event.pointerId)
    rail.classList.add('vsidian-scroll-dragging')
    move(event)
  })
  rail.addEventListener('pointermove', move)
  rail.addEventListener('lostpointercapture', () => {
    drag = undefined
    rail.classList.remove('vsidian-scroll-dragging')
  })
  rail.addEventListener('wheel', event => {
    if (event.ctrlKey || !event.deltaY) return
    event.preventDefault()
    surface.scrollTop += event.deltaY * (event.deltaMode === 1 ? 24 : event.deltaMode === 2 ? surface.clientHeight : 1)
  }, { passive: false })
  rail.addEventListener('keydown', event => {
    if (event.ctrlKey || event.metaKey || event.altKey) return
    const { scrollTop, clientHeight, scrollHeight } = surface
    const next: Record<string, number> = {
      Home: 0, End: scrollHeight, ArrowUp: scrollTop - 24, ArrowDown: scrollTop + 24,
      PageUp: scrollTop - clientHeight, PageDown: scrollTop + clientHeight,
    }
    if (!Object.hasOwn(next, event.key)) return
    event.preventDefault()
    event.stopPropagation()
    surface.scrollTop = next[event.key]
  })
  return () => {
    resize.disconnect()
    content.disconnect()
    surface.removeEventListener('scroll', schedule)
    surface.removeEventListener('load', schedule, true)
    cancelAnimationFrame(frame)
    rail.remove()
    surface.classList.remove('vsidian-overlay-scrollport')
  }
}
