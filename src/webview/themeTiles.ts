// 两类主题共用灯牌字样、原生 radio、悬停与键盘预览生命周期。渲染只接触本次浮窗。
import { t } from '../shared/i18n'
import type { EditorThemeBadge } from '../shared/editorThemes'

export function drawThemeBadge(badge: HTMLElement, sample: EditorThemeBadge): void {
  if ('path' in sample) {
    const ns = 'http://www.w3.org/2000/svg'
    const svg = document.createElementNS(ns, 'svg')
    svg.setAttribute('viewBox', '0 0 160 48')
    const path = document.createElementNS(ns, 'path')
    path.setAttribute('d', sample.path)
    svg.append(path)
    badge.append(svg)
  } else {
    const heading = document.createElement('span')
    heading.textContent = sample.heading
    const text = document.createElement('span')
    text.textContent = sample.text
    badge.append(heading, text)
  }
}

interface TilePreview {
  name: string
  render(popup: HTMLElement, signal: AbortSignal): Promise<number | undefined>
}

export class ThemeTiles {
  private timer?: number
  private popup?: HTMLElement
  private previewEvents?: AbortController

  constructor(private readonly popupClass: string) {}

  bind(row: HTMLElement, radio: HTMLInputElement, preview: TilePreview): void {
    if (radio.disabled) return
    row.addEventListener('pointerenter', event => {
      if (event.pointerType !== 'touch') this.schedulePreview(row, preview)
    })
    row.addEventListener('pointerleave', () => this.leavePreview())
    radio.addEventListener('focus', () => {
      if (radio.matches(':focus-visible')) this.schedulePreview(row, preview)
    })
    radio.addEventListener('blur', () => this.dismissPreview())
  }

  dismissPreview(): void {
    window.clearTimeout(this.timer)
    this.previewEvents?.abort()
    this.popup?.remove()
    this.popup = undefined
  }

  private schedulePreview(row: HTMLElement, preview: TilePreview): void {
    this.dismissPreview()
    const events = this.previewEvents = new AbortController()
    const opts = { signal: events.signal }
    const close = () => this.dismissPreview()
    document.addEventListener('keydown', e => { if (e.key === 'Escape') close() }, opts)
    window.addEventListener('blur', close, opts)
    window.addEventListener('resize', close, opts)
    document.addEventListener('scroll', e => {
      if (this.popup && e.target !== this.popup && !this.popup.contains(e.target as Node)) close()
    }, { ...opts, capture: true })
    this.timer = window.setTimeout(() => void this.openPreview(row, preview, events.signal), 220)
  }

  private leavePreview(): void {
    window.clearTimeout(this.timer)
    this.timer = window.setTimeout(() => this.dismissPreview(), 140)
  }

  private async openPreview(row: HTMLElement, preview: TilePreview, signal: AbortSignal): Promise<void> {
    if (!row.getClientRects().length) return this.dismissPreview()
    const rect = row.getBoundingClientRect()
    const popup = this.popup = document.createElement('div')
    popup.className = this.popupClass
    popup.setAttribute('role', 'tooltip')
    popup.setAttribute('aria-label', preview.name)
    popup.addEventListener('pointerenter', () => window.clearTimeout(this.timer))
    popup.addEventListener('pointerleave', () => this.leavePreview())
    const gap = 10
    const width = Math.min(420, innerWidth - 2 * gap)
    const right = innerWidth - rect.right
    const beside = Math.max(right, rect.left) >= width + 2 * gap
    const below = innerHeight - rect.bottom >= rect.top
    const height = Math.min(420, (beside ? innerHeight : Math.max(rect.top, innerHeight - rect.bottom)) - 2 * gap)
    if (height < 50) return this.dismissPreview()
    const x = beside ? (right > rect.left ? rect.right + gap : rect.left - gap - width) : rect.left + (rect.width - width) / 2
    const y = beside ? rect.top + (rect.height - height) / 2 : below ? rect.bottom + gap : rect.top - height - gap
    popup.style.width = width + 'px'
    popup.style.height = height + 'px'
    popup.style.left = Math.max(gap, Math.min(innerWidth - width - gap, x)) + 'px'
    popup.style.top = Math.max(gap, Math.min(innerHeight - height - gap, y)) + 'px'
    popup.style.visibility = 'hidden'
    document.body.append(popup)

    try {
      const contentHeight = await preview.render(popup, signal)
      if (signal.aborted) return
      if (contentHeight === undefined) return this.dismissPreview()
      const fit = Math.min(height, contentHeight + 2)
      if (fit > 48 && fit < height) {
        // 短样张不截获相邻牌的鼠标；长样张保留内部滚动。
        popup.style.pointerEvents = 'none'
        popup.style.height = fit + 'px'
        if (beside || !below) popup.style.top = Math.min(innerHeight - fit - gap,
          parseFloat(popup.style.top) + (height - fit) * (beside ? 0.5 : 1)) + 'px'
      }
    } catch (error) {
      if (signal.aborted) return
      console.error('theme-preview', error)
      const root = popup.shadowRoot ?? popup
      root.replaceChildren(document.createTextNode(t('appearance.editorTheme.previewError')))
      popup.style.height = 'auto'
      popup.style.padding = '16px'
      popup.style.pointerEvents = 'none'
    }
    // 静态样图优先借用整排右侧留白；可滚动的长文贴近触发牌，便于指针移入。
    if (beside && getComputedStyle(popup).pointerEvents === 'none') {
      const last = row.parentElement?.lastElementChild?.getBoundingClientRect()
      if (last && last.top === rect.top && innerWidth - last.right >= width + 2 * gap) {
        popup.style.left = last.right + gap + 'px'
      }
    }
    popup.style.visibility = 'visible'
  }
}
