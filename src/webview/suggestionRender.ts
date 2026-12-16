import type { AddonSuggestionFrame, AddonSuggestionMount } from '../shared/addonSuggestionLayout'
import type { SuggestionProvider } from './addonSuggestions'
import type { SuggestionPanel } from './suggestionSession'

type Frame = Omit<AddonSuggestionFrame, 'accept'> & {
  accept(id: string, key: 'Enter' | 'Tab' | 'click'): boolean
}

/** 一个会话一个隔离容器。外层裁剪固定定位的内容，内层 Shadow DOM 隔离选择器。 */
export class SuggestionRender {
  readonly region = document.createElement('div')
  private readonly root = document.createElement('div')
  private update?: ReturnType<AddonSuggestionMount>
  private interaction?: Event
  private current?: Frame
  private revision = 0

  constructor(private readonly panel: SuggestionPanel, readonly spec: NonNullable<SuggestionProvider['render']>) {
    const { signal } = panel
    const host = document.createElement('div')
    host.attachShadow({ mode: 'open' }).append(this.root)
    this.region.dataset.suggestionSlot = spec.slot
    this.region.append(host)
    spec.signal.addEventListener('abort', panel.close, { signal })
    signal.addEventListener('abort', () => {
      this.root.replaceChildren()
      this.update = this.current = this.interaction = undefined
    }, { once: true })
    for (const type of ['keydown', 'click', 'input', 'compositionend']) {
      this.root.addEventListener(type, event => {
        // Chromium 的 IME 定稿可能是非 trusted 的 compositionend，只允许它刷新查询。
        if ((!event.isTrusted && event.type !== 'compositionend') || (event instanceof KeyboardEvent && (event.isComposing || event.keyCode === 229)) ||
          (event instanceof InputEvent && event.isComposing)) return
        // 原生事件的两个监听器之间可能执行微任务；以 eventPhase 判断是否仍在分发。
        this.interaction = event
      }, { capture: true, signal })
    }
  }

  /** 挂载和重绘都在查询/高亮的故障边界内。绘制本身、迟到的回调不能触发写入。 */
  draw(frame: Frame): void {
    const { signal } = this.panel
    const revision = ++this.revision
    this.current = undefined
    const { mount } = this.spec
    const update = this.update ??= mount(this.root, signal)
    if (signal.aborted) return
    const valid = () => this.current === frame && !signal.aborted && !this.panel.composing &&
      this.interaction && this.interaction.eventPhase !== Event.NONE
    update({
      ...frame,
      items: frame.items.map(item => ({ ...item, highlights: item.highlights?.map(range => ({ ...range })),
        wikilink: item.wikilink && { ...item.wikilink } })),
      search: query => {
        if (valid() && typeof query === 'string') frame.search(query)
      },
      accept: id => {
        const event = this.interaction
        if (!valid() || (event?.type !== 'keydown' && event?.type !== 'click')) return false
        const key = event instanceof KeyboardEvent && (event.key === 'Enter' || event.key === 'Tab') ? event.key : 'click'
        if (!frame.accept(id, key)) return false
        // 确认后焦点可能已回正文，禁止同一 Enter 再插入换行或触发按钮的原生点击。
        event.preventDefault()
        event.stopPropagation()
        return true
      },
    })
    if (!signal.aborted && revision === this.revision) this.current = frame
  }
}
