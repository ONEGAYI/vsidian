// 联想临时预览只派发视图装饰。字段原文、选区和确认动作都不取自这里。
import { StateEffect, StateField } from '@codemirror/state'
import { Decoration, type DecorationSet, EditorView, WidgetType } from '@codemirror/view'
import type { AddonSuggestionPreview } from '../shared/addonSuggestions'
import { isValidCalloutTypeInput } from '../shared/calloutSyntax'
import { scheduleCalloutIconResolve } from './calloutIconMount'

const show = StateEffect.define<DecorationSet>()
export const suggestionPreviewField = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(value, tr) {
    if (tr.docChanged || tr.selection) return Decoration.none
    for (const effect of tr.effects) if (effect.is(show)) return effect.value
    return value
  },
  provide: field => EditorView.decorations.from(field),
})

class PreviewWidget extends WidgetType {
  constructor(private readonly text: string, private readonly callout: boolean) { super() }

  eq(other: PreviewWidget): boolean {
    return this.text === other.text && this.callout === other.callout
  }

  toDOM(): HTMLElement {
    const node = document.createElement('span')
    node.className = 'vsidian-suggestion-inline-preview'
    node.setAttribute('aria-hidden', 'true')
    if (this.callout) {
      node.dataset.callout = this.text
      const icon = document.createElement('span')
      icon.className = 'callout-icon'
      node.append(icon)
      scheduleCalloutIconResolve(icon)
    }
    node.append(this.text)
    return node
  }
}

/** 每个 Live 实例只持有当前高亮对应的一项；预览注册可先于联想单独释放。 */
export class SuggestionPreviewLayer {
  private owner?: AbortSignal
  private decorations = Decoration.none
  private queued = false

  constructor(private readonly view: () => EditorView | null) {}

  set(preview: AddonSuggestionPreview | null, position: number, insertText: string, owner: AbortSignal): void {
    this.clear()
    if (owner.aborted || preview === null) return
    let text: string
    if (preview.kind === 'text') text = insertText.replace(/\n/g, ' ↵ ')
    else if (preview.kind === 'callout' && typeof preview.type === 'string' && isValidCalloutTypeInput(preview.type)) {
      text = preview.type.trim().toLowerCase()
    } else throw new TypeError('invalid suggestion preview')
    if (!text) return
    this.owner = owner
    owner.addEventListener('abort', this.clear, { once: true })
    const widget = new PreviewWidget(text, preview.kind === 'callout')
    this.decorations = Decoration.set([Decoration.widget({ widget, side: 1 }).range(position)])
    this.schedule()
  }

  readonly clear = (): void => {
    if (!this.owner) return
    this.owner.removeEventListener('abort', this.clear)
    this.owner = undefined
    this.decorations = Decoration.none
    this.schedule()
  }

  private schedule(): void {
    // 同步候选可能来自 CM6 updateListener，不能嵌套 dispatch。合并同栈的重查、
    // 释放和重绘，微任务只读最新装饰，不让迟到任务复活上一帧。
    if (this.queued) return
    this.queued = true
    queueMicrotask(() => {
      this.queued = false
      const view = this.view()
      if (view && view.state.field(suggestionPreviewField) !== this.decorations) {
        view.dispatch({ effects: show.of(this.decorations) })
      }
    })
  }
}
