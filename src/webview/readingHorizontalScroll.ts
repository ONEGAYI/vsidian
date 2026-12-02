import { bindLocale } from './localeDom'

interface ScrollTarget {
  surface: HTMLElement
  codeDock?: () => HTMLElement | null
}

type ScrollEdges = Pick<DOMRectReadOnly, 'top' | 'bottom' | 'left' | 'right'>

interface ClipAncestor {
  edges: ScrollEdges
  x: boolean
  y: boolean
  scrollsY: boolean
}

interface ScrollRail {
  element: HTMLElement
  content: HTMLElement
  target: ScrollTarget | null
}

interface Candidate {
  target: ScrollTarget
  scopes: HTMLElement[]
  clip: ScrollEdges
  top: number
  left: number
  right: number
  range: number
  priority: number
}

/** client 区不含外框与原生滚动条。 */
function scrollport(element: HTMLElement, rect = element.getBoundingClientRect()): ScrollEdges {
  const left = rect.left + element.clientLeft
  const top = rect.top + element.clientTop
  return { left, top, right: left + element.clientWidth, bottom: top + element.clientHeight }
}

function measureClip(element: HTMLElement): ClipAncestor | null {
  const style = getComputedStyle(element)
  const x = !!style.overflowX && style.overflowX !== 'visible'
  const y = !!style.overflowY && style.overflowY !== 'visible'
  if ((!x && !y) || style.display === 'contents') return null
  return {
    edges: scrollport(element), x, y,
    scrollsY: style.overflowY === 'scroll' || style.overflowY === 'auto' && element.scrollHeight > element.clientHeight,
  }
}

/** 相交得到实际可见区域；最近的纵向滚动区拥有自己的横条。 */
function codeClip(
  element: HTMLElement,
  viewport: HTMLElement,
  bounds: ScrollEdges,
  cache: Map<HTMLElement, ClipAncestor | null>,
): { edges: ScrollEdges; scopes: HTMLElement[] } {
  let { top, bottom, left, right } = bounds
  const scopes: HTMLElement[] = []
  for (let ancestor = element.parentElement; ancestor && ancestor !== viewport; ancestor = ancestor.parentElement) {
    let clip = cache.get(ancestor)
    if (clip === undefined) {
      clip = measureClip(ancestor)
      cache.set(ancestor, clip)
    }
    if (!clip) continue
    if (clip.scrollsY) scopes.push(ancestor)
    if (clip.x) {
      left = Math.max(left, clip.edges.left)
      right = Math.min(right, clip.edges.right)
    }
    if (clip.y) {
      top = Math.max(top, clip.edges.top)
      bottom = Math.min(bottom, clip.edges.bottom)
    }
  }
  scopes.push(viewport)
  return { edges: { top, bottom, left, right }, scopes }
}

function clearAncestorRails(bottom: number, height: number, left: number, right: number, occupied: ScrollEdges[]): number {
  for (const rail of occupied) {
    if (left < rail.right && right > rail.left && bottom > rail.top && bottom - height < rail.bottom) {
      bottom = rail.top
    }
  }
  return bottom
}

/** 每个阅读滚动区共享一条横条。先放外层，再让内层横条向上避开重叠的外层横条。 */
export class ReadingHorizontalScroll {
  readonly scrollbar: HTMLElement
  private readonly listeners = new AbortController()
  private readonly surfaces = new Map<HTMLElement, ScrollTarget>()
  private readonly rails = new Map<HTMLElement, ScrollRail>()
  private readonly observer: ResizeObserver | undefined
  private readonly intersection: IntersectionObserver | undefined
  private observedClips = new Set<HTMLElement>()
  private frame: number | undefined

  constructor(private readonly viewport: HTMLElement) {
    const rootRail = this.createRail()
    this.scrollbar = rootRail.element
    this.rails.set(viewport, rootRail)
    const { signal } = this.listeners
    viewport.addEventListener('scroll', event => {
      for (const rail of this.rails.values()) {
        if (rail.target && event.target === rail.target.surface) {
          rail.element.scrollLeft = rail.target.surface.scrollLeft
          return
        }
      }
      // 捕获内层 HTML 滚动区的 scroll；主阅读区不动，代码块也可能移动。
      this.refresh()
    }, { capture: true, signal })
    viewport.addEventListener('pointerdown', event => this.activateAt(event), { signal })
    viewport.addEventListener('wheel', event => {
      if (event.deltaX !== 0 || event.shiftKey && event.deltaY !== 0) this.activateAt(event)
    }, { passive: true, signal })
    if (typeof ResizeObserver === 'function') {
      this.observer = new ResizeObserver(() => this.refresh())
      this.observer.observe(viewport)
    }
    if (typeof IntersectionObserver === 'function') {
      // 前面的图片或折叠块可把目标推离视口，而不改变目标自身的尺寸。
      this.intersection = new IntersectionObserver(() => this.refresh(), { root: viewport })
    }
  }

  get activeRails(): Array<{ scope: HTMLElement; scrollbar: HTMLElement; surface: HTMLElement }> {
    return [...this.rails].flatMap(([scope, rail]) => rail.target && !rail.element.hidden
      ? [{ scope, scrollbar: rail.element, surface: rail.target.surface }] : [])
  }

  private createRail(): ScrollRail {
    const doc = this.viewport.ownerDocument
    const element = doc.createElement('div')
    element.className = 'vsidian-reading-scrollbar'
    element.hidden = true
    element.tabIndex = 0
    element.setAttribute('role', 'region')
    bindLocale(element, 'aria-label', 'reading.horizontalScrollbar')
    const content = doc.createElement('div')
    element.append(content)
    const rail: ScrollRail = { element, content, target: null }
    // 脱挂的内层横条随其 DOM 回收，不登记到控制器长寿命的 AbortSignal。
    element.addEventListener('scroll', () => {
      if (rail.target) rail.target.surface.scrollLeft = element.scrollLeft
    })
    return rail
  }

  track(owner: HTMLElement, surface: HTMLElement, codeDock?: ScrollTarget['codeDock']): void {
    if (!this.surfaces.has(owner)) {
      this.surfaces.set(owner, { surface, codeDock })
      if (codeDock) surface.classList.add('vsidian-reading-code-scroll-surface')
      this.observer?.observe(surface)
      this.intersection?.observe(surface)
    }
    this.refresh()
  }

  untrack(owner: HTMLElement): void {
    const target = this.surfaces.get(owner)
    if (!target) return
    this.surfaces.delete(owner)
    if (target.codeDock) target.surface.classList.remove('vsidian-reading-code-scroll-surface')
    this.observer?.unobserve(target.surface)
    this.intersection?.unobserve(target.surface)
    for (const rail of this.rails.values()) if (rail.target === target) rail.target = null
    this.refresh()
  }

  refresh(): void {
    if (this.frame !== undefined || (this.surfaces.size === 0 && this.rails.size === 1 &&
      this.scrollbar.hidden && this.observedClips.size === 0)) return
    this.frame = requestAnimationFrame(() => {
      this.frame = undefined
      this.update()
    })
  }

  dispose(): void {
    this.listeners.abort()
    this.observer?.disconnect()
    this.intersection?.disconnect()
    if (this.frame !== undefined) cancelAnimationFrame(this.frame)
    for (const rail of this.rails.values()) rail.element.remove()
    this.rails.clear()
  }

  /** 只让显式手势换目标；原生 scroll 事件可能来自已经换出的内容。 */
  private activateAt(event: Event): void {
    for (const node of event.composedPath()) {
      if (node === this.viewport) break
      if (!(node instanceof HTMLElement)) continue
      const target = this.surfaces.get(node)
      if (target) {
        if (![...this.rails.values()].some(rail => rail.target === target)) this.update(target)
        break
      }
    }
  }

  /** 拖窄裁切容器可能只改其可见范围，既不滚动、也不改变代码区尺寸。 */
  private observeClips(next: Set<HTMLElement>): void {
    for (const clip of this.observedClips) if (!next.has(clip)) this.observer?.unobserve(clip)
    for (const clip of next) if (!this.observedClips.has(clip)) this.observer?.observe(clip)
    this.observedClips = next
  }

  private update(preferred?: ScrollTarget): void {
    const viewport = this.viewport.getBoundingClientRect()
    const viewportClip = scrollport(this.viewport, viewport)
    const clips = new Map<HTMLElement, ClipAncestor | null>()
    const selected = new Map<HTMLElement, Candidate>()
    if (viewport.height > 0) {
      for (const entry of this.surfaces.values()) {
        const { surface } = entry
        const clientWidth = surface.clientWidth
        const range = surface.scrollWidth - clientWidth
        if (range <= 0) continue
        const rect = surface.getBoundingClientRect()
        if (rect.bottom <= viewport.top || rect.top >= viewport.bottom) continue
        const { edges: clip, scopes } = entry.codeDock ? codeClip(surface, this.viewport, viewportClip, clips)
          : { edges: viewportClip, scopes: [this.viewport] }
        const left = Math.max(rect.left + surface.clientLeft, clip.left)
        const right = Math.min(rect.left + surface.clientLeft + clientWidth, clip.right)
        if (right <= left || Math.max(rect.top, clip.top) >= Math.min(rect.bottom, clip.bottom)) continue
        const scope = scopes[0]!
        const previous = selected.get(scope)
        // 指针显式换目标；否则在同一层保留可见的原目标，不抢别层的横条。
        const priority = entry === preferred ? 2 : entry === this.rails.get(scope)?.target ? 1 : 0
        if (!previous || priority > previous.priority || priority === previous.priority && rect.top < previous.top) {
          selected.set(scope, { target: entry, scopes, clip, top: rect.top, left, right, range, priority })
        }
      }
    }

    for (const [scope, rail] of this.rails) {
      if (selected.has(scope)) continue
      rail.target = null
      if (scope === this.viewport) rail.element.hidden = true
      else {
        rail.element.remove()
        this.rails.delete(scope)
      }
    }
    const ordered = [...selected].sort((a, b) => a[1].scopes.length - b[1].scopes.length)
    const heights = new Map<HTMLElement, number>()
    for (const [scope] of ordered) {
      let rail = this.rails.get(scope)
      if (!rail) {
        rail = this.createRail()
        this.rails.set(scope, rail)
        // 横条在裁切区外绘制，不改作者容器的 DOM 或布局；所有横条共用同一定位基准。
        this.scrollbar.after(rail.element)
      }
      rail.element.hidden = false
    }
    for (const [scope] of ordered) heights.set(scope, this.rails.get(scope)!.element.getBoundingClientRect().height)

    const placed = new Map<HTMLElement, ScrollEdges>()
    for (const [scope, candidate] of ordered) {
      const { target, clip, scopes, range } = candidate
      const rail = this.rails.get(scope)!
      const height = heights.get(scope)!
      const occupied = scopes.slice(1).flatMap(outer => placed.get(outer) ?? [])
        .sort((a, b) => b.bottom - a.bottom)
      let { left, right } = candidate
      let bottom = clearAncestorRails(clip.bottom, height, left, right, occupied)
      let docked = false
      const dock = target.codeDock?.()
      if (dock) {
        const slot = dock.getBoundingClientRect()
        const { edges } = codeClip(dock, this.viewport, viewportClip, clips)
        const dockLeft = Math.max(left, slot.left, edges.left)
        const dockRight = Math.min(right, slot.right, edges.right)
        // 完整槽高可见、也未被外层横条盖住才归位；否则贴滚动区的可用底边。
        if (slot.height >= height && slot.top >= Math.max(clip.top, edges.top) &&
          slot.bottom <= Math.min(clip.bottom, edges.bottom) && dockRight > dockLeft &&
          clearAncestorRails(slot.bottom, height, dockLeft, dockRight, occupied) === slot.bottom) {
          bottom = slot.bottom
          left = dockLeft
          right = dockRight
          docked = true
        }
      }
      if (height <= 0 || bottom - height < clip.top || bottom <= candidate.top) {
        rail.target = null
        rail.element.hidden = true
        continue
      }
      placed.set(scope, { top: bottom - height, bottom, left, right })
      this.applyRail(rail, target, range, left - viewport.left, right - left, bottom - viewport.bottom, docked)
    }
    this.observeClips(new Set([...clips].flatMap(([element, clip]) => clip ? [element] : [])))
  }

  private applyRail(rail: ScrollRail, target: ScrollTarget, range: number, offsetX: number, width: number, offsetY: number, docked: boolean): void {
    const { element, content } = rail
    rail.target = target
    element.style.translate = offsetY === 0 ? '' : `0 ${offsetY}px`
    element.classList.toggle('vsidian-reading-scrollbar-docked', docked)
    element.style.marginLeft = `${offsetX}px`
    element.style.width = `${width}px`
    // 可见轨道变窄时也保留相同的 scrollLeft 范围，能滚到代码最右端。
    content.style.width = `${width + range}px`
    // RTL 目标的 scrollLeft 是负值；底栏必须在相同坐标系中同步。
    element.style.direction = getComputedStyle(target.surface).direction
    element.scrollLeft = target.surface.scrollLeft
  }
}
